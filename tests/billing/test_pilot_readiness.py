"""Rehearse the closed pilot in a disposable database, with fictitious accounts."""
from dataclasses import replace
from datetime import date, timedelta
import json
import unittest
from unittest.mock import patch
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb

from cluster import Cluster
from pilot_readiness import check_readiness
from pilot_roster import Seat, check_roster
from pilot_series import SeriesPlan, _series_status, check_series, initialize_series


class ReadinessTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()
        cls.addClassCleanup(cls.pg.close)
        cls.pg.start()
        cls.pg.install()

    def setUp(self):
        self.plans = []
        with self.pg.connect() as conn:
            conn.execute("delete from billing.pilot_seats")
            conn.execute("delete from billing.pilot_control")
            conn.execute("insert into billing.pilot_control default values")
            for _ in range(3):
                entity = uuid4()
                siren = conn.execute("select lpad((count(*)+1)::text,9,'0') from billing.entities").fetchone()[0]
                conn.execute("insert into billing.entities values (%s,'trainer',%s,'Atelier test','Rue test','30 jours')",
                             (entity, siren))
                self.plans.append(SeriesPlan(entity, siren, "first", "ESSAI-", 4, "ESSAI-0001", True))
            self.plans[0] = replace(self.plans[0], mode="resume", last_reference="ESSAI-0099",
                                    last_issue_date=date.today()-timedelta(days=1), expected_next="ESSAI-0100",
                                    reconciled=True, previous_stopped=True)
            a, b, c = (plan.entity for plan in self.plans)
            self.seats = [
                Seat(1, uuid4(), uuid4(), ((a, "owner"), (b, "owner"))),
                Seat(2, uuid4(), uuid4(), ((a, "reader"),)),
                Seat(3, uuid4(), uuid4(), ((a, "editor"),)),
                Seat(4, uuid4(), uuid4(), ((c, "owner"),)),
            ]
            for seat in self.seats:
                self.add_seat(conn, seat)

    def add_seat(self, conn, seat):
        conn.execute("insert into auth.users values (%s)", (seat.account,))
        conn.execute("insert into public.trainers values (%s,%s)", (seat.trainer, seat.account))
        conn.execute("insert into billing.pilot_seats(slot,user_id) values (%s,%s)", (seat.slot, seat.account))
        for entity, permission in seat.grants:
            conn.execute("insert into billing.memberships values (%s,'trainer',%s,%s)",
                         (entity, seat.account, permission))

    def prepare(self):
        for plan in self.plans:
            self.assertEqual(initialize_series(self.pg, plan)["status"], "initialized")

    def check(self):
        return check_readiness(self.pg, self.seats, self.plans)

    def test_four_then_five_seats_share_three_series_without_writes(self):
        self.assertTrue(check_roster(self.pg, self.seats)["ready"])
        self.assertEqual(check_series(self.pg, self.plans[0])["status"], "ready")
        self.assertEqual(self.check()["issues"], [f"series_uninitialized:{i}" for i in (1, 2, 3)])
        self.prepare()
        summary = {"read_only_slots": [2], "multi_entity_slots": [1], "entities": 3,
                   "shared_entities": 1, "verified_series": 3}
        self.assertEqual(check_readiness(self.pg, self.seats[::-1], self.plans[::-1]),
                         {"ready": True, "issues": [], "summary": summary})
        fifth = Seat(5, uuid4(), uuid4(), ((self.plans[1].entity, "reader"),))
        with self.pg.connect() as conn:
            self.add_seat(conn, fifth)
        self.assertIn("unexpected_seat:5", self.check()["issues"])
        self.seats.append(fifth)
        summary.update(read_only_slots=[2, 5], shared_entities=2)
        self.assertEqual(self.check(), {"ready": True, "issues": [], "summary": summary})
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("select enabled from billing.pilot_control").fetchall(), [(False,)])
            self.assertEqual(conn.execute("select count(*) from billing.pilot_seats where enabled").fetchone(), (0,))
            for plan in self.plans:
                self.assertEqual(conn.execute("""select count(*) from billing.access_history
                    where entity_id=%s and change='series.INSERT'""", (plan.entity,)).fetchone(), (1,))

    def test_omitted_duplicate_unexpected_malformed_and_divergent_plans(self):
        self.prepare()
        a, b, c = self.plans
        unrelated = replace(c, entity=uuid4())
        report = check_readiness(self.pg, self.seats[::-1], [c, a, a, unrelated, None])
        self.assertFalse(report["ready"])
        self.assertCountEqual(report["issues"], ["duplicate_plan:1", "missing_plan:2",
                                                 "unexpected_plan:4", "invalid_entry:5"])
        self.assertEqual(report["summary"]["verified_series"], 1)
        for plan in (a, b, c, unrelated):
            for value in (str(plan.entity), plan.siren, plan.expected_next, plan.prefix, "Atelier test"):
                self.assertNotIn(value, json.dumps(report))
        for seat in self.seats:
            self.assertNotIn(str(seat.account), json.dumps(report))
            self.assertNotIn(str(seat.trainer), json.dumps(report))
        self.assertFalse(check_readiness(self.pg, self.seats, None)["ready"])
        self.assertEqual(check_readiness(None, self.seats, self.plans)["issues"], ["fixture_required"])
        self.assertEqual(check_readiness(self.pg, self.seats[:3], self.plans)["issues"], ["cohort_size"])
        changed = [replace(a, last_reference="ESSAI-0100", expected_next="ESSAI-0101"),
                   replace(b, siren=c.siren), replace(c, issuer_confirmed=False)]
        self.assertEqual(check_readiness(self.pg, self.seats, changed)["issues"],
                         ["series_conflict:1", "issuer_mismatch:2", "issuer_confirmation_required:3"])
        self.assertTrue(self.check()["ready"])

    def test_changed_permissions_external_reference_and_active_pilot(self):
        self.prepare()
        with self.pg.connect() as conn:
            conn.execute("update billing.memberships set permission='editor' where user_id=%s", (self.seats[1].account,))
            conn.execute("""insert into billing.mission_postings
                (entity_id,source_user,origin,mission_id,allocation,reference)
                values (%s,%s,'personal',%s,'external',%s)""",
                         (self.plans[0].entity, self.seats[0].account, uuid4(), self.plans[0].expected_next))
        self.assertCountEqual(self.check()["issues"], ["grants_mismatch:2", "external_conflict:1"])
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=true where slot=3")
            conn.execute("update billing.pilot_control set enabled=true")
        report = self.check()
        self.assertFalse(report["ready"])
        self.assertIn("seat_enabled:3", report["issues"])
        self.assertIn("control_not_closed", report["issues"])

    def test_one_read_only_snapshot_despite_concurrent_change(self):
        self.prepare()
        connections = []

        def inspect(conn, plan, last):
            self.assertEqual(conn.execute("show transaction_read_only").fetchone(), ("on",))
            self.assertEqual(conn.execute("show transaction_isolation").fetchone(), ("repeatable read",))
            if not connections:
                with self.pg.connect() as other:
                    other.execute("update billing.pilot_control set enabled=true")
            connections.append(conn)
            return _series_status(conn, plan, last)

        with patch("pilot_readiness._series_status", side_effect=inspect):
            self.assertTrue(self.check()["ready"])
        self.assertEqual(len(connections), 3)
        self.assertTrue(all(c is connections[0] for c in connections))
        self.assertIn("control_not_closed", self.check()["issues"])
        with patch("pilot_readiness._series_status", side_effect=psycopg.Error(self.plans[0].siren)):
            self.assertEqual(self.check(), {"ready": False, "issues": ["check_unavailable"]})

    def test_first_simulated_issue_and_stop_preserve_the_number(self):
        self.prepare()
        self.assertTrue(self.check()["ready"])
        plan = self.plans[0]
        client, doc = uuid4(), uuid4()
        owner, reader = self.seats[:2]
        # A separate action in this disposable test, outside the preflight.
        with self.pg.connect() as conn:
            conn.execute("""update billing.entities set print_identity='{"status":"ei","civil_name":"Alice Exemple"}',
                vat_number='FR00000000001',recovery_notice='Indemnité de 40 €',discount_notice='Sans escompte',
                penalty_notice='Taux BCE majoré de 10 points' where id=%s""", (plan.entity,))
            conn.execute("insert into billing.customers values (%s,%s,'Client fictif','Rue test',null,null)",
                         (plan.entity, client))
            conn.execute("update billing.pilot_seats set enabled=true")
            conn.execute("update billing.pilot_control set enabled=true")
        content = {"service_date": str(date.today()), "due_date": str(date.today()+timedelta(days=30)),
                   "lines": [{"label": "Formation", "unit": "heure", "quantity": "2", "unit_price": "100",
                              "regime": "standard", "vat_rate": "20"}]}
        with self.pg.connect(role="authenticated", user=owner.account) as conn:
            conn.execute("select billing.save_draft(%s,%s,%s,0,%s,'invoice',null,%s)",
                         (plan.entity, doc, uuid4(), client, Jsonb(content)))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.pg.connect(
                role="authenticated", user=reader.account) as conn:
            conn.execute("select billing.issue_simulation(%s,%s,%s,1)", (plan.entity, doc, uuid4()))
        with self.pg.connect(role="authenticated", user=owner.account) as conn:
            issued = conn.execute("select billing.issue_simulation(%s,%s,%s,1)", (plan.entity, doc, uuid4())).fetchone()[0]
            self.assertEqual(issued["number"], plan.expected_next)
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_control set enabled=false")
            conn.execute("update billing.pilot_seats set enabled=false")
        self.assertEqual(self.check()["issues"], ["already_issued:1"])
        with self.pg.connect(role="authenticated", user=owner.account) as conn:
            self.assertIsNone(conn.execute("select billing_api.document(%s,%s)", (plan.entity, doc)).fetchone()[0])
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("select number from billing.documents where entity_id=%s and id=%s",
                                          (plan.entity, doc)).fetchone(), (plan.expected_next,))
            self.assertEqual(conn.execute("select last_value from billing.series where entity_id=%s",
                                          (plan.entity,)).fetchone(), (100,))
