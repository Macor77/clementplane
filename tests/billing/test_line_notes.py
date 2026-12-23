"""Public invoice-line notes in the disposable PostgreSQL fixture."""
import hashlib
import json
import os
import unittest
from uuid import uuid4
from xml.etree import ElementTree as ET

import psycopg
from psycopg.types.json import Jsonb

from cluster import Cluster, DDL
import test_foundation as foundation
from test_foundation import value


class LineNotesTest(unittest.TestCase):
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
        f.routing_fixture()
        self.line = dict(f.content["lines"][0], service_dates=[f.content["service_date"]])

    def content(self, *lines):
        return dict(self.f.content, lines=list(lines))

    def preview(self, conn, content):
        return value(conn, "select billing_api.preview_document(%s,%s,'invoice',null,%s)",
                     (self.f.entity, self.f.client, Jsonb(content)))

    def test_validate_save_and_preview_without_losing_an_incomplete_draft(self):
        f, doc = self.f, uuid4()
        with f.as_user() as conn:
            limit = "é" * 500
            draft = self.content(dict(self.line, line_note=limit))
            self.assertEqual(self.preview(conn, draft)["lines"][0]["line_note"], limit)
            f.save(conn, doc, content=draft)
            for invalid in (None, 42, ["note"], {}, limit + "x", "a\x07", "b\x7f", "c\uffff"):
                data = self.content(dict(self.line, line_note=invalid))
                with self.subTest(invalid=invalid):
                    with self.assertRaisesRegex(psycopg.Error, "BILLING_INVALID_LINE_NOTE"), conn.transaction():
                        self.preview(conn, data)
                    with self.assertRaisesRegex(psycopg.Error, "BILLING_INVALID_LINE_NOTE"), conn.transaction():
                        f.save(conn, doc, content=data, revision=1)
            self.assertEqual(value(conn, "select content from billing.documents where id=%s", (doc,)), draft)
            # A note never serves as the mandatory service label.
            incomplete = self.content(dict(self.line, label="\t\u00a0\n", line_note="Trajet"))
            f.save(conn, doc, content=incomplete, revision=1)
            with self.assertRaisesRegex(psycopg.Error, "BILLING_INVALID_LINE"), conn.transaction():
                f.issue(conn, doc, revision=2)
            self.assertEqual(value(conn, "select status from billing.documents where id=%s", (doc,)), "draft")

    def test_issued_invoice_and_credit_keep_notes_separate_from_label_and_totals(self):
        f = self.f
        note = 'Trajet <Paris> & retour\nPéages inclus'
        lines = [dict(self.line, line_note=note), dict(self.line, line_note="\t\n\u00a0\u202f")]
        data = self.content(*lines)
        docs, xmls = [], []
        with f.as_user() as conn:
            plain = self.preview(conn, self.content(self.line, self.line))
            preview = self.preview(conn, data)
            self.assertEqual(preview["lines"][0].pop("line_note"), note)
            self.assertEqual(preview, plain)
            for kind, tag in (("invoice", "InvoiceLine"), ("credit", "CreditNoteLine")):
                doc = uuid4()
                f.save(conn, doc, content=data, kind=kind, original=docs[0] if docs else None)
                f.issue(conn, doc)
                docs.append(doc)
                dispatch = value(conn, "select billing_api.prepare_delivery(%s,%s,%s)",
                                 (f.entity, doc, uuid4()))
                xml = dispatch["xml"]
                self.assertEqual(hashlib.sha256(xml.encode()).hexdigest(), dispatch["sha256"])
                root = ET.fromstring(xml)
                first, second = root.findall("{*}" + tag)
                self.assertEqual([n.text for n in first.findall("{*}Note")], [note])
                self.assertEqual(first.findtext("{*}Item/{*}Name"), self.line["label"])
                self.assertIsNone(second.find("{*}Note"))
                self.assertNotIn("Trajet", root.findtext("{*}Note"))
                xmls.append((kind + " with line note", xml))
        with self.pg.connect() as conn:
            for doc in docs:
                archived = value(conn, """select content from billing.archives
                    where document_id=%s and format='snapshot-json-v1'""", (doc,))
                frozen = json.loads(archived)["amounts"]["lines"]
                self.assertEqual(frozen[0]["line_note"], note)
                self.assertNotIn("line_note", frozen[1])
        with f.as_user(f.other) as conn:
            for doc in docs:
                self.assertIsNone(value(conn, "select billing_api.document(%s,%s)", (f.entity, doc)))
                self.assertIsNone(value(conn, "select billing_api.delivery(%s,%s)", (f.entity, doc)))
        if os.environ.get("BILLING_TEST_UBL_VALIDATORS"):
            from validate_xml import validate
            validate(xmls)

    def test_pdf_rejection_preserves_number_and_worker_gets_the_corrected_note(self):
        f, doc = self.f, uuid4()
        with self.pg.connect() as conn:
            conn.execute("insert into billing.pdf_issuers values (%s)", (f.entity,))
        with f.as_user() as conn:
            f.save(conn, doc, content=self.content(dict(self.line, line_note="🚲")))
            with self.assertRaisesRegex(psycopg.Error, "BILLING_PDF_LINE_TEXT"), conn.transaction():
                f.issue(conn, doc)
            self.assertIsNone(value(conn, "select number from billing.documents where id=%s", (doc,)))
            f.save(conn, doc, content=self.content(dict(self.line, line_note="Vélo")), revision=1)
            self.assertEqual(f.issue(conn, doc, revision=2)["number"], "TEST-10000")
        with self.pg.connect(role="billing_pdf_worker") as conn:
            job = value(conn, "select billing.reserve_pdf(%s)", (f.entity,))
            self.assertEqual(json.loads(job["source"])["amounts"]["lines"][0]["line_note"], "Vélo")

    def test_guard_and_replay_preserve_archives_and_function_permissions(self):
        migration = (DDL / "050_line_notes.sql").read_text()
        with self.assertRaisesRegex(psycopg.Error, "Fixture required"), self.pg.connect() as conn:
            conn.execute(migration)
        f, doc = self.f, uuid4()
        with f.as_user() as conn:
            f.save(conn, doc)
            f.issue(conn, doc)

        def state(conn):
            rights = conn.execute("""select oid,proowner,proacl::text,prosecdef,proconfig
                from pg_proc where pronamespace='billing'::regnamespace
                and proname in ('priced_lines','save_draft','check_pdf_print','ubl') order by oid""").fetchall()
            self.assertEqual(len(rights), 4)
            archive = value(conn, "select content from billing.archives where document_id=%s", (doc,))
            xml = value(conn, "select billing.ubl(snapshot) from billing.documents where id=%s", (doc,))
            return rights, archive, xml

        with self.pg.connect() as conn:
            before = state(conn)
            conn.execute("set clementplane.billing_fixture='on'")
            conn.execute(migration)
            self.assertEqual(state(conn), before)
