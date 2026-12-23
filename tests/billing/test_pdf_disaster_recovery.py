"""Recover genuine, already issued simulation PDFs on a new disposable server.

Outside CI, install the locked pdf-lib dependency with npm ci --ignore-scripts
--omit=dev, then use the same local PostgreSQL, GoTrue and PostgREST binaries as
test_account_recovery. No remote project or external storage is used.
"""
import base64
from contextlib import ExitStack, closing
from datetime import date, timedelta
import hashlib
import os
from pathlib import Path
import secrets
import shutil
import subprocess
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4

from cluster import Cluster
from phone_backend import _auth, _request, _rest, _service_roles, start
from recovery_inventory import inventory
from services.billing import pdf_worker
from services.billing.fixture_vault import FixtureVault, verify_export
from test_account_recovery import TRANSIENT, financial, verify_factor
from test_replay import restore_snapshot, snapshot


def enroll(auth, token):
    factor = _request(auth, "/factors", token=token,
                      data={"factor_type": "totp", "friendly_name": "Reprise PDF"})
    verified, _ = verify_factor(auth, token, factor)
    return verified["access_token"]


def run_node(script, raw=b""):
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node requis pour le rendu PDF")
    return subprocess.run([node, "--input-type=module", "-e", script],
                          input=raw, stdout=subprocess.PIPE, cwd=Path(pdf_worker.__file__).parent,
                          check=True, timeout=15).stdout


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE") and os.environ.get("BILLING_TEST_POSTGREST"),
                     "Configurer GoTrue et PostgREST de recette")
class PdfDisasterRecoveryTest(unittest.TestCase):
    def issue_pair(self, lab, owner, entity):
        # QA-0001 predates PDF archiving. Keep it alongside the new invoice and credit.
        with lab._pg.connect() as conn:
            conn.execute("insert into billing.pdf_issuers values (%s)", (entity,))
            customer, day = conn.execute("""
                select id::text, (now() at time zone 'Europe/Paris')::date
                from billing.customers where entity_id=%s
            """, (entity,)).fetchone()
        content = {"service_date": str(day), "due_date": str(day + timedelta(days=15)),
                   "lines": [{"label": "Formation", "unit": "jour", "quantity": "1",
                              "unit_price": "100", "regime": "standard", "vat_rate": "20"}]}
        invoice, credit = str(uuid4()), str(uuid4())
        for doc, kind, original, number in ((invoice, "invoice", None, "QA-0002"),
                                            (credit, "credit", invoice, "QA-0003")):
            args = {"p_entity": entity, "p_document": doc}
            financial(lab.rest, owner, "/rpc/save_draft", {
                **args, "p_command": str(uuid4()), "p_revision": 0, "p_customer": customer,
                "p_kind": kind, "p_original": original, "p_content": content,
            })
            issued = financial(lab.rest, owner, "/rpc/issue_simulation", {
                **args, "p_command": str(uuid4()), "p_revision": 1,
            })
            self.assertEqual(issued["number"], number)
            self.assertEqual(pdf_worker.process_pdf(lab._pg.connect, entity), "stored")
        return invoice, credit

    def digest(self, api, owner, entity, doc, number):
        copy = financial(api, owner, "/rpc/document_pdf", {"p_entity": entity, "p_document": doc})
        self.assertEqual((copy["state"], copy["entity_id"], copy["document_id"], copy["number"]),
                         ("ready", entity, doc, number))
        raw = base64.b64decode(copy["base64"])
        digest = hashlib.sha256(raw).hexdigest()
        self.assertEqual(digest, copy["sha256"])
        return digest

    def check_export(self, api, owner, other, entity, before, sources, titles):
        scope = {"p_entity": entity}
        full = financial(api, owner, "/rpc/export_entity", scope)
        hashes = verify_export(full, entity)
        self.assertEqual({doc: hashes["pdf_copies", doc, None] for doc in before}, before)
        ticket = financial(api, owner, "/rpc/export_begin", scope)
        bundle = ticket["bundle"]
        self.assertCountEqual([c["document_id"] for c in bundle["pdf_copies"]], before)
        self.assertEqual(bundle["recovery_index"]["pdf_copies"],
                         {doc: [sources[doc], digest] for doc, digest in before.items()})
        for copy in bundle["pdf_copies"]:
            doc, ref = copy["document_id"], copy["base64"]
            self.assertEqual((ref["id"], ref["sha256"]), (doc, before[doc]))
            half = ref["bytes"] // 2
            raw = bytearray()
            for offset, size in ((0, half), (half, ref["bytes"] - half)):
                item = {"section": "pdf_copies", "id": doc, "sha256": before[doc],
                        "offset": offset, "length": size}
                page = {**scope, "p_export": ticket["export_id"], "p_items": [item]}
                with self.assertRaisesRegex(RuntimeError, "HTTP 403$"):
                    financial(api, other, "/rpc/export_page", page)
                [part] = financial(api, owner, "/rpc/export_page", page)["items"]
                self.assertEqual((part["id"], part["offset"]), (doc, offset))
                raw.extend(base64.b64decode(part["base64"]))
            self.assertEqual(hashlib.sha256(raw).hexdigest(), before[doc])
            # Reopen the reassembled file and check the number inside the PDF.
            title = run_node("""
                import {readFileSync} from "node:fs";
                import {PDFDocument} from "pdf-lib";
                const pdf = await PDFDocument.load(readFileSync(0), {updateMetadata: false});
                if (!pdf.getPageCount()) process.exit(1);
                process.stdout.write(pdf.getTitle());
            """, raw)
            self.assertEqual(title.decode(), titles[doc])

    def test_invoice_and_credit_after_source_loss(self):
        try:
            run_node("import {PDFDocument} from 'pdf-lib'")
        except subprocess.CalledProcessError:
            self.fail("pdf-lib requis à la racine du dépôt (npm ci --ignore-scripts --omit=dev)")
        with TemporaryDirectory() as external:
            path, key = Path(external) / "sealed.sqlite", os.urandom(32)
            with start() as lab:
                original = lab._pg.base
                accounts = list(lab.accounts)
                old = _request(lab.auth, "/token?grant_type=password", data=accounts[0])["access_token"]
                [grant] = financial(lab.rest, old, "/pilot_access")
                entity = grant["entity_id"]
                invoice, credit = self.issue_pair(lab, old, entity)
                numbers = {invoice: "QA-0002", credit: "QA-0003"}
                # Keep only independently computed fingerprints outside the backup.
                before = {doc: self.digest(lab.rest, old, entity, doc, num) for doc, num in numbers.items()}
                self.assertNotEqual(before[invoice], before[credit])
                with lab._pg.connect() as conn:
                    sources = {doc: hashlib.sha256(raw).hexdigest() for doc, raw in conn.execute("""
                        select document_id::text,content from billing.archives
                         where entity_id=%s and format='snapshot-json-v1'
                    """, (entity,))}
                    # The other trainer must be authorized in their own entity for a meaningful denial.
                    conn.execute("update billing.pilot_seats set enabled=true where slot=2")
                baseline = inventory(lab._pg)
                with closing(FixtureVault(path, key)) as vault:
                    vault.archive("lab", "recovery", date.today(), snapshot(lab._pg, *TRANSIENT))

            self.assertFalse(original.exists())
            target = Cluster()
            self.addCleanup(target.close)
            target.start()
            with closing(FixtureVault(path, key)) as vault:
                _, auth_password = restore_snapshot(target, vault.restore("lab", "recovery"))

        self.assertTrue(baseline == inventory(target), "A restored application table differs")
        self.assertEqual(pdf_worker.process_pdf(target.connect, entity), "idle")
        auth_password, rest_password = _service_roles(target, auth_password)
        jwt = secrets.token_urlsafe(48)
        with ExitStack() as stack:
            auth = _auth(stack, target, auth_password, jwt, signup=False)
            one, other = [_request(auth, "/token?grant_type=password", data=a)["access_token"] for a in accounts]
            api = _rest(stack, target, rest_password, jwt, one, expected_numbers=("QA-0001", *numbers.values()))
            scope = {"p_entity": entity}
            other = enroll(auth, other)
            [other_grant] = financial(api, other, "/pilot_access")
            self.assertNotEqual(other_grant["entity_id"], entity)
            for doc, num in numbers.items():
                args = {**scope, "p_document": doc}
                for token, status in ((old, 401), (other, 403)):
                    with self.assertRaisesRegex(RuntimeError, f"HTTP {status}$"):
                        financial(api, token, "/rpc/document_pdf", args)
                self.assertEqual(self.digest(api, one, entity, doc, num), before[doc])
            restored = financial(api, one, "/rpc/document", {**scope, "p_document": credit})["snapshot"]
            self.assertEqual((restored["kind"], restored["original_number"]), ("credit", numbers[invoice]))
            with self.assertRaisesRegex(RuntimeError, "HTTP 403$"):
                financial(api, one, "/rpc/export_begin", scope)
            owner = enroll(auth, one)
            self.check_export(api, owner, other, entity, before, sources,
                              {invoice: "Facture QA-0002", credit: "Avoir QA-0003"})
            for token in (owner, other):
                _request(auth, "/logout", data={}, token=token)
        with target.connect() as conn:
            self.assertEqual(conn.execute("""
                select (select count(*) from auth.sessions), (select count(*) from billing.documents),
                       (select count(*) from billing.pdf_copies), (select count(*) from public.email_logs),
                       (select count(*) from billing.dispatches)
            """).fetchone(), (0, 3, 2, 0, 0))
