"""Numbering previews and final allocation in the disposable PostgreSQL fixture."""
import base64
import json
import unittest
from uuid import uuid4

import psycopg

from cluster import Cluster
import test_foundation as foundation
from test_foundation import value


class SeriesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()
        cls.addClassCleanup(cls.pg.close)
        cls.pg.start()
        cls.pg.install()

    def setUp(self):
        # Reuse the two issuers, mixed memberships and eligible draft without
        # inheriting or rediscovering the foundation test methods.
        self.f = foundation.BillingTest()
        self.f.pg = self.pg
        self.f.setUp()

    def preview(self, conn, entity=None):
        return value(conn, "select billing_api.series_preview(%s)", (entity or self.f.entity,))

    def arrange(self, last, digits, days=-1):
        with self.pg.connect() as conn:
            return value(conn, """
                update billing.series set prefix='FA-TEST/', last_value=%s, min_digits=%s,
                    last_issue_date=(now() at time zone 'Europe/Paris')::date + %s::int
                where entity_id=%s returning last_issue_date::text
            """, (last, digits, days, self.f.entity))

    def test_only_active_writers_may_preview_their_own_series(self):
        f = self.f
        for user in (f.owner, f.editor):
            with f.as_user(user) as conn:
                self.assertEqual(self.preview(conn)["next_number"], "TEST-10000")
                for sql in ("select * from billing.series", "update billing.series set min_digits=2"):
                    with self.assertRaises(psycopg.errors.InsufficientPrivilege), conn.transaction():
                        conn.execute(sql)
        for user, entity in ((f.reader, f.entity), (f.other, f.entity), (f.of, f.entity),
                             (f.admin, f.entity), (f.owner, f.other_entity),
                             (f.owner, f.of_entity), (f.owner, uuid4())):
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), f.as_user(user) as conn:
                self.preview(conn, entity)
        for role in ("anon", "service_role"):
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.pg.connect(role=role) as conn:
                self.preview(conn)
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=false where user_id=%s", (f.owner,))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege), f.as_user() as conn:
            self.preview(conn)

    def test_first_number_and_width_limits(self):
        self.arrange(0, 15, None)
        with self.f.as_user() as conn:
            self.assertEqual(self.preview(conn), dict(entity_id=str(self.f.entity), status="ready",
                             last_number=None, last_date=None, next_number="FA-TEST/000000000000001"))
        with self.pg.connect() as conn:
            for digits in (0, 16):
                with self.assertRaises(psycopg.errors.CheckViolation), conn.transaction():
                    conn.execute("update billing.series set min_digits=%s where entity_id=%s",
                                 (digits, self.f.entity))

    def test_draft_replay_frozen_number_and_export(self):
        f = self.f
        previous = self.arrange(99, 4)
        doc, command = uuid4(), uuid4()
        with f.as_user() as conn:
            before = self.preview(conn)
            self.assertEqual(before, dict(entity_id=str(f.entity), status="ready", last_number="FA-TEST/0099",
                                          last_date=previous, next_number="FA-TEST/0100"))
            f.save(conn, doc)
            self.assertEqual(self.preview(conn), before)
            self.assertIsNone(value(conn, "select number from billing.documents where id=%s", (doc,)))
        with f.as_user() as conn:
            result = f.issue(conn, doc, cmd=command)
            self.assertEqual(result["number"], before["next_number"])
        with f.as_user() as conn:
            self.assertEqual(f.issue(conn, doc, cmd=command), result)
            after = self.preview(conn)
            bundle = value(conn, "select billing_api.export_entity(%s)", (f.entity,))
        document, = bundle["documents"]
        archive, = [a for a in bundle["archives"] if a["format"] == "snapshot-json-v1"]
        original = json.loads(base64.b64decode(archive["base64"]))
        for item in (document, document["snapshot"], original):
            self.assertEqual(item["number"], before["next_number"])
        self.assertEqual(after, dict(entity_id=str(f.entity), status="ready", last_number=result["number"],
                                     last_date=original["issued_on"], next_number="FA-TEST/0101"))
        self.assertEqual((bundle["series"]["last_value"], bundle["series"]["min_digits"]), (100, 4))

    def test_two_previews_do_not_reserve_or_truncate_numbers(self):
        f = self.f
        self.arrange(9999, 4)
        first, second = uuid4(), uuid4()
        with f.as_user() as owner, f.as_user(f.editor) as editor:
            f.save(owner, first)
            f.save(editor, second)
            self.assertEqual(self.preview(owner)["next_number"], "FA-TEST/10000")
            self.assertEqual(self.preview(editor), self.preview(owner))
        with f.as_user(f.editor) as conn:
            self.assertEqual(f.issue(conn, second)["number"], "FA-TEST/10000")
        with f.as_user() as conn:
            self.assertEqual(f.issue(conn, first)["number"], "FA-TEST/10001")
        with f.as_user(f.other) as conn:
            self.assertEqual(self.preview(conn, f.other_entity)["next_number"], "TEST-10000")

    def test_last_valid_number_still_replays_after_exhaustion(self):
        f = self.f
        self.arrange(999999999999998, 15)
        doc, command = uuid4(), uuid4()
        with f.as_user() as conn:
            self.assertEqual(self.preview(conn)["next_number"], "FA-TEST/999999999999999")
            f.save(conn, doc)
            result = f.issue(conn, doc, cmd=command)
        with f.as_user() as conn:
            self.assertEqual(result["number"], "FA-TEST/999999999999999")
            self.assertEqual(self.preview(conn)["status"], "exhausted")
            self.assertEqual(f.issue(conn, doc, cmd=command), result)

    def test_external_reference_after_preview_stops_issue_without_skipping(self):
        f = self.f
        external, issued, pending = uuid4(), uuid4(), uuid4()
        with self.pg.connect() as conn:
            trainer = value(conn, "select id from trainers where user_id=%s", (f.owner,))
            conn.execute("""insert into trainer_personal_missions values
                (%s,%s,%s,'Atelier','Titre','Client','day',100,'[]','confirmed')""",
                         (external, f.owner, trainer))
        mark = "select billing_api.mark_external(%s,%s,'personal',%s,%s)"
        with f.as_user() as conn:
            f.save(conn, issued)
            f.issue(conn, issued)
            f.save(conn, pending)
            self.assertEqual(self.preview(conn)["next_number"], "TEST-10001")
            with self.assertRaisesRegex(psycopg.Error, "REFERENCE_ALREADY_ISSUED"), conn.transaction():
                value(conn, mark, (f.entity, uuid4(), external, " TEST-10000 "))
        with f.as_user() as conn:
            value(conn, mark, (f.entity, uuid4(), external, "TEST-10001"))
        with f.as_user() as conn:
            self.assertEqual(self.preview(conn)["status"], "external")
            self.assertIsNone(self.preview(conn)["next_number"])
            with self.assertRaisesRegex(psycopg.Error, "BILLING_SERIES_EXTERNAL"), conn.transaction():
                f.issue(conn, pending)
            self.assertEqual(self.preview(conn)["last_number"], "TEST-10000")
            self.assertIsNone(value(conn, "select number from billing.documents where id=%s", (pending,)))

    def test_unavailable_series_keeps_the_draft_unnumbered(self):
        f = self.f
        doc = uuid4()
        with f.as_user() as conn:
            f.save(conn, doc)
        for status, error in (("future", "CHRONOLOGY"), ("exhausted", "EXHAUSTED"), ("missing", "REQUIRED")):
            if status == "future":
                self.arrange(99, 4, 2)
            elif status == "exhausted":
                self.arrange(999999999999999, 15)
            else:
                with self.pg.connect() as conn:
                    conn.execute("delete from billing.series where entity_id=%s", (f.entity,))
            with self.subTest(status=status), f.as_user() as conn:
                before = self.preview(conn)
                self.assertEqual(before["status"], status)
                self.assertIsNone(before["next_number"])
                with self.assertRaisesRegex(psycopg.Error, "BILLING_SERIES_" + error), conn.transaction():
                    f.issue(conn, doc)
                self.assertEqual(self.preview(conn), before)
                self.assertEqual(conn.execute("select status, number, snapshot from billing.documents where id=%s",
                                              (doc,)).fetchone(), ("draft", None, None))
