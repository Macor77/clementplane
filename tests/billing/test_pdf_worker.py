"""Private PDF queue, immutable copies and owner exports in disposable PostgreSQL."""
import base64
import hashlib
import json
import unittest
from unittest.mock import patch
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb

from cluster import Cluster
import test_foundation as foundation
from test_foundation import value
from services.billing import pdf_worker
from services.billing.fixture_vault import verify_export


PDF = b"%PDF-1.7\n% Fiction\n%%EOF"


class PdfWorkerTest(unittest.TestCase):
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
        self.entity, self.doc = f.entity, uuid4()
        self.ids = self.entity, self.doc
        with self.pg.connect() as conn:
            conn.execute("insert into billing.pdf_issuers values (%s)", (self.entity,))
            conn.execute("""update billing.entities set french_services=true,reform_group='large_eti',
                         tax_basis='cash' where id=%s""", (self.entity,))
            conn.execute("""update billing.customers set fiscal_verified=true,category='individual',
                         email_consent=true,billing_email='client@example.invalid' where entity_id=%s""",
                         (self.entity,))
        with f.as_user() as conn:
            f.save(conn, self.doc)
            command = uuid4()
            self.number = f.issue(conn, self.doc, cmd=command)["number"]
            self.assertEqual(f.issue(conn, self.doc, cmd=command)["number"], self.number)

    def reserve(self):
        with self.pg.connect(role="billing_pdf_worker") as conn:
            return value(conn, "select billing.reserve_pdf(%s)", (self.entity,))

    def expire(self):
        # Move the clock on the disposable job only. No sleeps or global time changes.
        with self.pg.connect() as conn:
            updated = conn.execute("""update billing.pdf_jobs set available_at=clock_timestamp()-interval '1 second'
                                   where entity_id=%s and document_id=%s""", self.ids)
            self.assertEqual(updated.rowcount, 1)

    def finish(self, job, pdf=PDF, role="billing_pdf_worker"):
        with self.pg.connect(role=role, user=self.f.owner) as conn:
            return value(conn, "select billing.finish_pdf(%s,%s,%s,%s,%s)",
                         (job["entity"], job["document"], job["lease"], job["sha256"], pdf))

    def read(self, conn):
        return value(conn, "select billing_api.document_pdf(%s,%s)", self.ids)

    def set_session(self, conn):
        claims = dict(sub=str(self.f.owner), aal="aal2", session_id=str(uuid4()))
        conn.execute("select set_config('request.jwt.claims',%s,true)", (json.dumps(claims),))

    def test_unprintable_draft_does_not_consume_a_number_or_block_other_copies(self):
        f, doc = self.f, uuid4()
        with f.as_user() as conn:
            for revision,(suffix,patch) in enumerate((
                    ("PARTY", {"buyer_name":"Exemple Łódź"}),
                    ("LINE", {"lines":[dict(f.content["lines"][0],label="Atelier 🎒")]}),
                    ("NOTE", {"notes":"Règlement 試"}))):
                f.save(conn,doc,revision=revision,content=dict(f.content,**patch))
                with self.assertRaisesRegex(psycopg.Error,"BILLING_PDF_"+suffix+"_TEXT"), conn.transaction():
                    f.issue(conn,doc,revision=revision+1)
                self.assertIsNone(value(conn,"select number from billing.documents where id=%s",(doc,)))
                self.assertEqual(value(conn,"select billing_api.series_preview(%s)",(self.entity,))["next_number"],"TEST-10001")
            f.save(conn,doc,revision=3,content=dict(f.content,notes="Œuvre · Cafe\u0301 — 30\u202f€"))
            self.assertEqual(f.issue(conn,doc,revision=4)["number"],"TEST-10001")
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select count(*) from billing.pdf_jobs where entity_id=%s",(self.entity,)),2)

    def test_expired_lease_cannot_replace_the_new_run(self):
        first = self.reserve()
        self.assertEqual((first["entity"], first["document"]), (str(self.entity), str(self.doc)))
        self.assertEqual(hashlib.sha256(first["source"].encode()).hexdigest(), first["sha256"])
        self.assertEqual(json.loads(first["source"])["pdf_archive"], 1)
        self.assertIsNone(self.reserve())
        self.expire()
        self.assertFalse(self.finish(first))
        second = self.reserve()
        self.assertEqual(first["source"], second["source"])
        self.assertNotEqual(first["lease"], second["lease"])
        self.assertFalse(self.finish(first))
        for change in (dict(entity=str(self.f.other_entity)), dict(document=str(uuid4())), dict(sha256="0"*64)):
            self.assertFalse(self.finish(dict(second, **change)))
        for invalid in (b"not a PDF%%EOF", b"%PDF-1.7\ntruncated"):
            with self.assertRaisesRegex(psycopg.Error, "BILLING_PDF_INVALID"):
                self.finish(second, invalid)
        self.assertTrue(self.finish(second))
        self.assertFalse(self.finish(second, b"%PDF-1.7\nReplacement\n%%EOF"))
        self.assertIsNone(self.reserve())
        for sql in ("update billing.pdf_copies set content=content", "delete from billing.pdf_copies"):
            with self.assertRaisesRegex(psycopg.Error, "BILLING_IMMUTABLE"), self.pg.connect() as conn:
                conn.execute(sql + " where entity_id=%s and document_id=%s", self.ids)

    def test_failed_render_retries_without_early_email_or_incomplete_export(self):
        def process():
            return pdf_worker.process_pdf(self.pg.connect, self.entity)

        with patch.object(pdf_worker, "render", side_effect=ValueError("test")) as render:
            self.assertEqual(process(), "retry")
            self.assertEqual(process(), "idle")
            render.assert_called_once()
        with self.pg.connect() as conn:
            self.assertEqual(value(conn, "select failures from billing.pdf_jobs where entity_id=%s", (self.entity,)), 1)
        command = (*self.ids, uuid4())
        with self.f.as_user() as conn:
            self.set_session(conn)
            pending = self.read(conn)
            self.assertEqual(pending["state"], "pending")
            self.assertIsNone(pending["base64"])
            for sql, args in (("prepare_delivery(%s,%s,%s)", command), ("export_entity(%s)", (self.entity,)),
                              ("export_begin(%s)", (self.entity,))):
                with self.assertRaisesRegex(psycopg.Error, "BILLING_PDF_PENDING"), conn.transaction():
                    value(conn, "select billing_api." + sql, args)
        self.expire()
        with patch.object(pdf_worker, "render", return_value=PDF) as render:
            self.assertEqual(process(), "stored")
            self.assertEqual(process(), "idle")
            render.assert_called_once()
        with self.f.as_user() as conn:
            receipt = value(conn, "select billing_api.prepare_delivery(%s,%s,%s)", command)
            self.assertEqual(receipt["plan"]["channel"], "email")
            self.assertEqual(base64.b64decode(self.read(conn)["base64"]), PDF)

    def test_no_upload_or_direct_worker_table_access_and_revoked_reader(self):
        denied = psycopg.errors.InsufficientPrivilege
        job = self.reserve()
        for role in ("authenticated", "billing_writer", "service_role", "anon"):
            with self.subTest(role=role), self.assertRaises(denied):
                self.finish(job, role=role)
        with self.f.as_user() as conn:
            for sql in ("select billing.reserve_pdf(%s)", "select * from billing.pdf_copies where entity_id=%s",
                        "insert into billing.pdf_issuers values (%s)"):
                with self.assertRaises(denied), conn.transaction():
                    conn.execute(sql, (self.entity,))
        with self.pg.connect(role="billing_pdf_worker") as conn:
            for sql in ("select * from billing.pdf_jobs", "select * from billing.archives", "select * from billing.pdf_copies"):
                with self.assertRaises(denied), conn.transaction():
                    conn.execute(sql)
        self.assertTrue(self.finish(job))
        with self.assertRaises(denied), self.f.as_user(self.f.other) as conn:
            self.read(conn)
        with self.f.as_user(self.f.reader) as conn:
            reply = self.read(conn)
            self.assertEqual((reply["state"], reply["number"]), ("ready", self.number))
            self.assertEqual((reply["entity_id"], reply["document_id"]), (str(self.entity), str(self.doc)))
            self.assertEqual(reply["sha256"], hashlib.sha256(PDF).hexdigest())
            self.assertEqual(base64.b64decode(reply["base64"]), PDF)
            with self.assertRaises(denied), conn.transaction():
                value(conn, "select billing_api.export_entity(%s)", (self.entity,))
            with self.pg.connect() as operator:
                operator.execute("update billing.pilot_seats set enabled=false where user_id=%s", (self.f.reader,))
            with self.assertRaises(denied), conn.transaction():
                self.read(conn)

    def test_complete_and_paged_exports_use_the_same_pdf_and_source(self):
        pdf = b"%PDF-1.7\n" + b"x"*524288 + b"\n%%EOF"
        job = self.reserve()
        self.assertTrue(self.finish(job, pdf))
        digest = hashlib.sha256(pdf).hexdigest()
        with self.f.as_user() as conn:
            self.set_session(conn)
            full = value(conn, "select billing_api.export_entity(%s)", (self.entity,))
            start = value(conn, "select billing_api.export_begin(%s)", (self.entity,))
            for bundle in (full, start["bundle"]):
                self.assertEqual(bundle["recovery_index_version"], 3)
                self.assertEqual(bundle["recovery_index"]["counts"]["pdf_copies"], 1)
                self.assertEqual(bundle["recovery_index"]["pdf_copies"], {str(self.doc): [job["sha256"], digest]})
            self.assertEqual(base64.b64decode(full["pdf_copies"][0]["base64"]), pdf)
            verify_export(full, self.entity)
            descriptor = start["bundle"]["pdf_copies"][0]["base64"]
            self.assertEqual(descriptor, dict(id=str(self.doc), bytes=len(pdf), sha256=digest))

            def page(offset, length, sha=digest):
                item = dict(section="pdf_copies", id=str(self.doc), offset=offset, length=length, sha256=sha)
                data = value(conn, "select billing_api.export_page(%s,%s,%s)",
                             (self.entity, start["export_id"], Jsonb([item])))
                return base64.b64decode(data["items"][0]["base64"])

            with self.assertRaisesRegex(psycopg.Error, "BILLING_EXPORT_CHANGED"), conn.transaction():
                page(0, 1, "0"*64)
            self.assertEqual(page(0, 524288) + page(524288, len(pdf)-524288), pdf)
