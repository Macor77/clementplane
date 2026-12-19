"""A trainer's assignment follows its own invoicing company, even with multiple grants."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import unittest
from uuid import uuid4

import psycopg

from cluster import Cluster
import test_foundation as foundation
from test_foundation import value


class MissionIssuerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()
        cls.addClassCleanup(cls.pg.close)
        cls.pg.start()
        cls.pg.install()

    def setUp(self):
        f = self.f = foundation.BillingTest()
        f.pg = self.pg
        f.setUp()
        self.a, self.b = f.entity, f.other_entity
        self.personal, self.shared, org = uuid4(), uuid4(), uuid4()
        with self.pg.connect() as conn:
            conn.execute("insert into billing.memberships values (%s,'trainer',%s,'editor')", (self.b, f.owner))
            trainer = value(conn, "select id from trainers where user_id=%s", (f.owner,))
            conn.execute("""insert into trainer_personal_missions values
                (%s,%s,%s,'Atelier','Titre','Client personnel','day',100,'[]','confirmed')""",
                         (self.personal, f.owner, trainer))
            conn.execute("insert into organizations values (%s,'OF fictif')", (org,))
            conn.execute("insert into missions values (%s,%s,'Formation','Titre',200)", (self.shared, org))
            for user in (f.owner, f.editor, f.other):
                conn.execute("""insert into mission_formateurs
                    select %s,id,'affecte' from trainers where user_id=%s""", (self.shared, user))

    def origin(self, mission):
        return "personal" if mission == self.personal else "organization"

    def save(self, conn, entity, doc, mission, allocation="final", revision=0, kind="invoice"):
        sources = [] if mission is None else [dict(origin=self.origin(mission), id=str(mission), allocation=allocation)]
        return self.f.save(conn, doc, revision=revision, entity=entity, kind=kind,
                           client=self.f.client if entity == self.a else self.f.other_client,
                           content=dict(self.f.content, missions=sources))

    def external(self, conn, entity, mission):
        return value(conn, "select billing_api.mark_external(%s,%s,%s,%s,'Ancienne facture')",
                     (entity, uuid4(), self.origin(mission), mission))

    def options(self, conn, entity, mission, state, link=None):
        origin = self.origin(mission)
        expected = [] if state is None else [(origin, state, 100 if origin == "personal" else 200)]
        for projection, args in (("mission_options(%s,%s)", (entity, mission)),
                                 ("mission_options_for_invoice(%s)", (entity,))):
            rows = conn.execute("select origin,billing_state,price from billing_api." + projection +
                                " where mission_id=%s", (*args, mission)).fetchall()
            self.assertEqual(rows, expected)
        self.assertEqual(value(conn, "select billing_api.draft_for_mission(%s,%s,%s)",
                               (entity, origin, mission)), link)

    def assert_blocked(self, conn, entity, mission):
        self.options(conn, entity, mission, None)
        for allocation in ("partial", "final"):
            with self.assertRaisesRegex(psycopg.Error, "BILLING_MISSION_UNAVAILABLE"), conn.transaction():
                self.save(conn, entity, uuid4(), mission, allocation)
        with self.assertRaisesRegex(psycopg.Error, "BILLING_MISSION_UNAVAILABLE"), conn.transaction():
            self.external(conn, entity, mission)

    def test_removing_a_grouped_line_releases_only_its_mission(self):
        f, doc = self.f, uuid4()
        first = dict(origin="personal", id=str(self.personal), allocation="final", line_number=1)
        second = dict(origin="organization", id=str(self.shared), allocation="final", line_number=2)
        # Identical labels must not confuse the two sessions.
        lines = [dict(f.content["lines"][0], unit_price=price) for price in ("100", "200")]
        with f.as_user() as conn:
            f.save(conn, doc, content=dict(f.content, lines=lines, missions=[first, second]))
            self.options(conn, self.a, self.personal, "available", doc)
            self.options(conn, self.a, self.shared, "available", doc)
            remaining = dict(second, line_number=1)
            f.save(conn, doc, revision=1, content=dict(f.content, lines=lines[1:], missions=[remaining]))
            self.options(conn, self.a, self.personal, "available")
            self.options(conn, self.a, self.shared, "available", doc)
            f.issue(conn, doc, revision=2)
            snapshot = value(conn, "select snapshot from billing.documents where id=%s", (doc,))
            self.assertEqual(snapshot["missions"], [remaining])
            self.assertEqual([line["unit_price"] for line in snapshot["amounts"]["lines"]], ["200"])
            self.options(conn, self.a, self.shared, "final")
            self.options(conn, self.a, self.personal, "available")
            self.options(conn, self.b, self.personal, "available")
            self.save(conn, self.a, uuid4(), self.personal)

    def test_invalid_mission_line_links_are_rejected_before_reservation(self):
        f = self.f
        first = dict(origin="personal", id=str(self.personal), allocation="final", line_number=1)
        second = dict(origin="organization", id=str(self.shared), allocation="final")
        lines = f.content["lines"] * 2
        invalid = [dict(f.content, lines=lines, missions=[first, second])]
        for bad in (None, False, "2", 0, -1, 1, 1.5, 3, 10**30, [], {}):
            invalid.append(dict(f.content, lines=lines, missions=[first, dict(second, line_number=bad)]))
        invalid.extend(dict(f.content, lines=bad, missions=[first]) for bad in (None, {}, [], [None], [""]))
        invalid.append({"missions": [first]})
        with f.as_user() as conn:
            for content in invalid:
                with self.subTest(content=content), self.assertRaisesRegex(psycopg.Error, "BILLING_INVALID_MISSIONS"), conn.transaction():
                    f.save(conn, uuid4(), content=content)
            self.options(conn, self.a, self.personal, "available")
            self.options(conn, self.a, self.shared, "available")

    def test_issue_rechecks_stored_line_numbers_before_posting(self):
        f, doc = self.f, uuid4()
        link = dict(origin="personal", id=str(self.personal), allocation="partial", line_number=2)
        with f.as_user() as conn:
            f.save(conn, doc, content=dict(f.content, lines=f.content["lines"] * 2, missions=[link]))
        # Simulate an inconsistent stored draft in the disposable fixture.
        with self.pg.connect() as conn:
            conn.execute("update billing.documents set content=content #- '{lines,1}' where id=%s", (doc,))
        with f.as_user() as conn:
            with self.assertRaisesRegex(psycopg.Error, "BILLING_INVALID_MISSIONS"), conn.transaction():
                f.issue(conn, doc)
            self.options(conn, self.a, self.personal, "available")
            self.assertIsNone(value(conn, "select number from billing.documents where id=%s", (doc,)))
        with self.pg.connect() as conn:
            self.assertEqual(value(conn, "select last_value from billing.series where entity_id=%s", (self.a,)), 9999)

    def test_final_draft_releases_on_detach_or_discard(self):
        with self.f.as_user() as conn:
            for mission in (self.personal, self.shared):
                doc = uuid4()
                self.save(conn, self.b, doc, mission)
                self.options(conn, self.b, mission, "available", doc)
                self.assert_blocked(conn, self.a, mission)
                self.save(conn, self.b, doc, None, revision=1)
                self.options(conn, self.a, mission, "available")
                self.options(conn, self.b, mission, "available")
                self.save(conn, self.a, doc, mission)
                self.assert_blocked(conn, self.b, mission)
                value(conn, "select billing_api.discard_draft(%s,%s,%s,1)", (self.a, doc, uuid4()))
                self.options(conn, self.b, mission, "available")
                self.external(conn, self.b, mission)
                self.options(conn, self.b, mission, "external")
                self.assert_blocked(conn, self.a, mission)

    def test_issued_deposit_and_partials_keep_issuer_after_discard(self):
        with self.f.as_user() as conn:
            for mission in (self.personal, self.shared):
                for kind in ("deposit", "invoice"):
                    doc = uuid4()
                    self.save(conn, self.a, doc, mission, "partial", kind=kind)
                    self.f.issue(conn, doc)
                    self.options(conn, self.a, mission, "partial")
                    self.assert_blocked(conn, self.b, mission)
                doc = uuid4()
                self.save(conn, self.a, doc, mission)
                self.options(conn, self.a, mission, "partial", doc)
                value(conn, "select billing_api.discard_draft(%s,%s,%s,1)", (self.a, doc, uuid4()))
                self.options(conn, self.a, mission, "partial")
                self.assert_blocked(conn, self.b, mission)
                final = uuid4()
                self.save(conn, self.a, final, mission)
                self.f.issue(conn, final)
                self.options(conn, self.a, mission, "final")
                self.assert_blocked(conn, self.b, mission)

    def test_stale_partial_cannot_issue_or_transfer_after_another_issuer_reserves(self):
        draft = uuid4()
        with self.f.as_user() as conn:
            self.save(conn, self.a, draft, self.shared, "partial")
            self.options(conn, self.b, self.shared, "available")
            self.save(conn, self.b, uuid4(), self.shared)
        with self.pg.connect() as conn:
            conn.execute("delete from billing.memberships where user_id=%s and entity_id=%s", (self.f.owner, self.b))
        with self.f.as_user() as conn:
            self.options(conn, self.b, self.shared, None)
            self.assert_blocked(conn, self.a, self.shared)
            with self.assertRaisesRegex(psycopg.Error, "BILLING_MISSION_UNAVAILABLE"), conn.transaction():
                self.f.issue(conn, draft)
            self.assertIsNone(value(conn, "select number from billing.documents where id=%s", (draft,)))
            self.save(conn, self.a, draft, None, revision=1)
        with self.pg.connect() as conn:
            self.assertEqual(value(conn, "select last_value from billing.series where entity_id=%s", (self.a,)), 9999)

    def test_same_of_assignment_is_independent_for_each_trainer(self):
        f, first, second = self.f, uuid4(), uuid4()
        with f.as_user() as conn:
            self.save(conn, self.a, first, self.shared)
        with f.as_user(f.editor) as conn:
            self.options(conn, self.a, self.shared, "available")
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), conn.transaction():
                conn.execute("select source_user from billing.open_missions")
            with self.assertRaisesRegex(psycopg.Error, "BILLING_MISSION_UNAVAILABLE"), conn.transaction():
                f.issue(conn, first)
            self.save(conn, self.a, second, self.shared)
            self.options(conn, self.a, self.shared, "available", second)
        with f.as_user() as conn:
            self.options(conn, self.a, self.shared, "available", first)
            f.issue(conn, first)
            self.assert_blocked(conn, self.b, self.shared)
        with f.as_user(f.editor) as conn:
            self.options(conn, self.a, self.shared, "available", second)
            f.issue(conn, second)
            self.options(conn, self.a, self.shared, "final")
        with f.as_user(f.other) as conn:
            self.options(conn, self.b, self.shared, "available")

    def test_concurrent_final_draft_and_external_claim_have_only_one_issuer(self):
        gate = Barrier(2)
        doc = uuid4()

        def claim(entity):
            try:
                with self.f.as_user() as conn:
                    gate.wait(timeout=5)
                    if entity == self.a:
                        self.save(conn, entity, doc, self.personal)
                    else:
                        self.external(conn, entity, self.personal)
                return entity
            except psycopg.Error as error:
                self.assertIn("BILLING_MISSION_UNAVAILABLE", str(error))
                return None

        with ThreadPoolExecutor(max_workers=2) as pool:
            winners = [entity for entity in pool.map(claim, (self.a, self.b)) if entity]
        self.assertEqual(len(winners), 1)
        with self.f.as_user() as conn:
            if winners[0] == self.a:
                self.options(conn, self.a, self.personal, "available", doc)
                self.assert_blocked(conn, self.b, self.personal)
            else:
                self.options(conn, self.b, self.personal, "external")
                self.assert_blocked(conn, self.a, self.personal)
