"""Rehearse the operator handover with fictional issuers only."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import date, timedelta
import json
import unittest
from uuid import uuid4

from psycopg.types.json import Jsonb

from cluster import Cluster
from pilot_series import SeriesPlan, _opening, check_series, initialize_series


def resume(entity, siren):
    return SeriesPlan(entity, siren, "resume", "FA-TEST-", 4, "FA-TEST-0100", True,
                      "FA-TEST-0099", date.today() - timedelta(days=1), True, True)


class PlanTest(unittest.TestCase):
    def test_explicit_origin_format_and_agreement(self):
        plan = resume(uuid4(), "000000001")
        today = date.today()
        self.assertEqual(_opening(plan, today), 99)
        self.assertEqual(_opening(replace(plan, last_reference="FA-TEST-9999", expected_next="FA-TEST-10000"),
                                  today), 9999)
        for changes in (dict(mode="automatic"), dict(mode="first"), dict(last_reference=None),
                        dict(last_reference="FA-TEST-0000"), dict(last_reference="FA-TEST-99"),
                        dict(last_reference="FA-TEST-0099 "), dict(last_reference="AV-TEST-0099"),
                        dict(last_reference="FA-TEST-999999999999999", expected_next="FA-TEST-1000000000000000"),
                        dict(prefix="FA-TEST-0", min_digits=3), dict(prefix="FA_"),
                        dict(min_digits=3), dict(min_digits=True), dict(min_digits=16),
                        dict(expected_next="FA-TEST-0101"), dict(issuer_confirmed=1),
                        dict(previous_stopped=False), dict(reconciled=False), dict(last_issue_date=None),
                        dict(last_issue_date=today + timedelta(days=1)), dict(siren="00000001")):
            with self.subTest(field=next(iter(changes))):
                self.assertIsInstance(_opening(replace(plan, **changes), today), str)
        self.assertFalse(initialize_series(None, plan)["ready"])
        self.assertNotIn(plan.siren, repr(plan))


class PilotSeriesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()
        cls.addClassCleanup(cls.pg.close)
        cls.pg.start()
        cls.pg.install()

    def setUp(self):
        self.owner, self.client = uuid4(), uuid4()
        with self.pg.connect() as conn:
            conn.execute("delete from billing.pilot_seats")
            conn.execute("delete from billing.pilot_control")
            conn.execute("insert into billing.pilot_control default values")
            conn.execute("insert into auth.users values (%s)", (self.owner,))
            conn.execute("insert into public.trainers values (%s,%s)", (uuid4(), self.owner))
            conn.execute("insert into billing.pilot_seats(slot,user_id) values (1,%s)", (self.owner,))
            self.plans = []
            for kind in ("trainer", "trainer", "organization"):
                entity = uuid4()
                siren = conn.execute("select lpad((count(*)+1)::text,9,'0') from billing.entities").fetchone()[0]
                conn.execute("insert into billing.entities values (%s,%s,%s,'Atelier test','Rue test','30 jours')",
                             (entity, kind, siren))
                conn.execute("insert into billing.memberships values (%s,%s,%s,'owner')", (entity, kind, self.owner))
                self.plans.append(resume(entity, siren))
            self.plan, self.other, self.of = self.plans
            conn.execute("""update billing.entities set print_identity='{"status":"ei","civil_name":"Alice Exemple"}',
                vat_number='FR00000000001',recovery_notice='Indemnité de 40 €',discount_notice='Sans escompte',
                penalty_notice='Taux BCE majoré de 10 points',training_certificate=true where id=%s""",
                         (self.plan.entity,))
            conn.execute("insert into billing.customers values (%s,%s,'Client fictif','Rue test',null,null)",
                         (self.plan.entity, self.client))

    def counter(self, plan):
        with self.pg.connect() as conn:
            return conn.execute("select last_value,min_digits from billing.series where entity_id=%s",
                                (plan.entity,)).fetchone()

    def test_read_only_then_concurrent_replay_and_independent_first_series(self):
        self.assertEqual(check_series(self.pg, self.plan), {"ready": True, "status": "ready", "issues": []})
        self.assertIsNone(self.counter(self.plan))
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda p: initialize_series(self.pg, p), [self.plan, self.plan]))
        self.assertCountEqual([r["status"] for r in results], ["initialized", "already_initialized"])
        self.assertEqual(self.counter(self.plan), (99, 4))
        self.assertIsNone(self.counter(self.other))
        first = SeriesPlan(self.other.entity, self.other.siren, "first", "FA-TEST-", 4, "FA-TEST-0001", True)
        self.assertEqual(initialize_series(self.pg, first)["status"], "initialized")
        self.assertEqual(self.counter(first), (0, 4))
        conflict = replace(self.plan, last_reference="FA-TEST-0100", expected_next="FA-TEST-0101")
        self.assertEqual(initialize_series(self.pg, conflict)["issues"], ["series_conflict"])
        self.assertEqual(self.counter(self.plan), (99, 4))
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("""select count(*) from billing.access_history
                where entity_id=%s and change='series.INSERT'""", (self.plan.entity,)).fetchone(), (1,))
            self.assertEqual(conn.execute("select enabled from billing.pilot_control").fetchall(), [(False,)])
            self.assertEqual(conn.execute("select enabled from billing.pilot_seats").fetchall(), [(False,)])

    def test_closed_pilot_and_matching_issuer_rechecked_without_exposing_references(self):
        plan = self.plan
        self.assertTrue(check_series(self.pg, plan)["ready"])
        for bad in (self.of, replace(plan, entity=self.other.entity), replace(plan, siren=self.other.siren)):
            report = initialize_series(self.pg, bad)
            self.assertEqual(report["issues"], ["issuer_mismatch"])
            for value in (str(bad.entity), str(self.owner), bad.siren, bad.last_reference, bad.expected_next):
                self.assertNotIn(value, json.dumps(report))
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=true")
        self.assertEqual(initialize_series(self.pg, plan)["issues"], ["pilot_not_closed"])
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=false")
            conn.execute("update billing.pilot_control set enabled=true")
        self.assertEqual(initialize_series(self.pg, plan)["issues"], ["pilot_not_closed"])
        with self.pg.connect() as conn:
            conn.execute("delete from billing.pilot_control")
        self.assertFalse(initialize_series(self.pg, plan)["ready"])
        for p in self.plans:
            self.assertIsNone(self.counter(p))

    def test_existing_start_history_blocks_recreation(self):
        with self.pg.connect() as conn:
            conn.execute("""insert into billing.access_history(entity_id,change,details,actor)
                values (%s,'series.INSERT','{}','fixture_owner')""", (self.plan.entity,))
        self.assertEqual(initialize_series(self.pg, self.plan)["issues"], ["series_conflict"])
        self.assertIsNone(self.counter(self.plan))

    def test_external_reference_conflicts_are_checked_before_starting(self):
        insert = """insert into billing.mission_postings
            (entity_id,source_user,origin,mission_id,allocation,reference)
            values (%s,%s,'personal',%s,'external',%s)"""
        with self.pg.connect() as conn:
            for ref in ("FA-TEST-0099", "AUTRE-0101", "FA-TEST-12/2026", "FA-TEST-" + "9"*30):
                conn.execute(insert, (self.plan.entity, self.owner, uuid4(), ref))
            conn.execute(insert, (self.other.entity, self.owner, uuid4(), "FA-TEST-0100"))
        self.assertTrue(check_series(self.pg, self.plan)["ready"])
        with self.pg.connect() as conn:
            conn.execute(insert, (self.plan.entity, self.owner, uuid4(), " FA-TEST-0102 "))
        self.assertEqual(initialize_series(self.pg, self.plan)["issues"], ["external_conflict"])
        self.assertIsNone(self.counter(self.plan))

    def issue_next(self, plan):
        self.assertEqual(initialize_series(self.pg, plan)["status"], "initialized")
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=true")
            conn.execute("update billing.pilot_control set enabled=true")
        doc, cmd = uuid4(), uuid4()
        content = {"service_date": str(date.today()), "due_date": str(date.today()+timedelta(days=30)),
                   "lines": [{"label": "Formation", "unit": "heure", "quantity": "2", "unit_price": "100",
                              "regime": "standard", "vat_rate": "20"}]}
        with self.pg.connect(role="authenticated", user=self.owner) as conn:
            conn.execute("select billing.save_draft(%s,%s,%s,0,%s,'invoice',null,%s)",
                         (plan.entity, doc, uuid4(), self.client, Jsonb(content)))
            for _ in range(2):
                issued = conn.execute("select billing.issue_simulation(%s,%s,%s,1)",
                                      (plan.entity, doc, cmd)).fetchone()[0]
                self.assertEqual(issued["number"], plan.expected_next)
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=false")
            conn.execute("update billing.pilot_control set enabled=false")
        self.assertEqual(initialize_series(self.pg, plan)["issues"], ["already_issued"])

    def test_first_number(self):
        self.issue_next(SeriesPlan(self.plan.entity, self.plan.siren, "first", "TEST/", 3, "TEST/001", True))
        self.assertEqual(self.counter(self.plan), (1, 3))

    def test_resume_preserves_padding(self):
        self.issue_next(self.plan)
        self.assertEqual(self.counter(self.plan), (100, 4))

    def test_resume_expands_width(self):
        self.issue_next(replace(self.plan, last_reference="FA-TEST-9999", expected_next="FA-TEST-10000"))
        self.assertEqual(self.counter(self.plan), (10000, 4))
