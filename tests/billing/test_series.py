"""Numbering previews and final allocation in the disposable PostgreSQL fixture."""
import base64
from copy import deepcopy
from datetime import date
import hashlib
import json
import os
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

    def test_vault_keeps_the_opening_width_and_rejects_broken_sequences(self):
        from services.billing.fixture_vault import FixtureVault, canonical, verify_export

        f = self.f
        # A new issuer with its real opening audit entry, not a counter changed after setup.
        issuer = uuid4()
        with self.pg.connect() as conn:
            siren = value(conn, "select lpad((count(*)+1)::text,9,'0') from billing.entities")
            conn.execute("""insert into billing.entities
                (id,kind,siren,legal_name,address,default_terms,print_identity,vat_number,
                 recovery_notice,discount_notice,penalty_notice)
                select %s,kind,%s,legal_name,address,default_terms,print_identity,vat_number,
                       recovery_notice,discount_notice,penalty_notice from billing.entities where id=%s""",
                         (issuer, siren, f.entity))
            conn.execute("insert into billing.memberships values (%s,'trainer',%s,'owner')", (issuer, f.owner))
            conn.execute("insert into billing.customers values (%s,%s,'Client fictif','Rue test',null,null)",
                         (issuer, f.client))
            conn.execute("insert into billing.series values (%s,'FA-',99,current_date-1,4)", (issuer,))
        f.entity = issuer
        first, second, draft = uuid4(), uuid4(), uuid4()
        with f.as_user() as conn:
            for doc in (first, second, draft):
                f.save(conn, doc)
                if doc != draft:
                    f.issue(conn, doc)
            bundle = value(conn, "select billing_api.export_entity(%s)", (issuer,))
        bundle["documents"].sort(key=lambda row: row["number"] or "", reverse=True)
        self.assertEqual([row["number"] for row in bundle["documents"]], ["FA-0101", "FA-0100", None])
        vault = FixtureVault(":memory:", os.urandom(32))
        self.addCleanup(vault.close)
        receipt = vault.archive_export(issuer, "reprise", date.today(), bundle)
        self.assertEqual(vault.restore_export(issuer, "reprise", receipt), bundle)

        for fault in ("counter", "end_date", "prefix", "width", "last_width_only", "start_width_only",
                      "no_start", "two_starts", "wrong_issuer", "invalid_date", "wrong_day", "draft_number"):
            bad = deepcopy(bundle)
            start = next(row for row in bad["access_history"] if row["change"] == "series.INSERT")
            if fault == "counter": bad["series"]["last_value"] += 1
            if fault == "end_date": bad["series"]["last_issue_date"] = start["details"]["date"]
            if fault == "prefix": start["details"]["prefix"] = "AV-"
            if fault == "width": start["details"]["min_digits"] = 3
            if fault == "last_width_only": del start["details"]["min_digits"]
            if fault == "start_width_only": del bad["series"]["min_digits"]
            if fault == "no_start": start["change"] = "memberships.INSERT"
            if fault == "two_starts":
                bad["access_history"].append(deepcopy(start))
                bad["recovery_index"]["counts"]["access_history"] += 1
            if fault == "wrong_issuer": start["entity_id"] = str(f.other_entity)
            if fault == "invalid_date": start["details"]["date"] = "2024-02-31"
            if fault == "wrong_day": start["details"]["date"] = "2099-12-31"
            if fault == "draft_number": bad["documents"][-1]["number"] = "FA-0102"
            with self.subTest(fault=fault), self.assertRaises(ValueError):
                verify_export(bad, issuer)

        # Keep the original, its hash and the inventory consistent so that only
        # the independent numbering/chronology check can detect these changes.
        for key, changed in (("number", "FA-0101"), ("number", "FA-0099"), ("number", "FA-100"),
                             ("issued_on", "2024-02-31"), ("issued_on", "2099-12-31")):
            bad = deepcopy(bundle)
            doc = next(d for d in bad["documents"] if d["id"] == str(first))
            if key == "number":
                doc["number"] = changed
            doc["snapshot"][key] = changed
            raw = canonical(doc["snapshot"])
            archive = next(a for a in bad["archives"] if a["document_id"] == str(first))
            archive.update(base64=base64.b64encode(raw).decode(), sha256=hashlib.sha256(raw).hexdigest())
            bad["recovery_index"]["archives"][str(first)] = archive["sha256"]
            with self.subTest(key=key, changed=changed), self.assertRaises(ValueError):
                verify_export(bad, issuer)

    def test_vault_legacy_inventory_defaults_to_one_digit_only_when_both_widths_absent(self):
        from services.billing.fixture_vault import verify_export

        f = self.f
        with f.as_user() as conn:
            doc = uuid4()
            f.save(conn, doc)
            f.issue(conn, doc)
            old = value(conn, "select billing_api.export_entity(%s)", (f.entity,))
        start = next(row["details"] for row in old["access_history"] if row["change"] == "series.INSERT")
        del start["min_digits"], old["series"]["min_digits"]
        verify_export(old, f.entity)
        for key in ("recovery_index", "recovery_index_version", "manual_handoffs", "series", "access_history"):
            del old[key]
        verify_export(old, f.entity)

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
