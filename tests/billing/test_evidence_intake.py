"""Private trial with real Auth, PostgREST, PostgreSQL, ClamAV and file parser."""
import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from datetime import timedelta
from http.client import HTTPResponse
from io import BytesIO
import json
import os
import secrets
import unittest
from unittest.mock import Mock
from uuid import uuid4

import psycopg

from cluster import Cluster
from evidence_lab import worker_connection
from phone_backend import _auth, _request, _rest, _service_roles, start
from services.billing.evidence import EvidenceGateway, MAX, Refusal, scan_over, validate_response
from test_account_recovery import TRANSIENT, financial
from test_auxiliary_files import png
from test_pdf_disaster_recovery import run_node
from test_replay import restore_snapshot, snapshot


def attachment(document, data, kind="image/png", name="justificatif.png", command=None):
    return {**document, "p_command": command or str(uuid4()), "p_name": name,
            "p_kind": kind, "p_base64": base64.b64encode(data).decode()}


def sign_in(auth, account):
    return _request(auth, "/token?grant_type=password", token=None, data=account)["access_token"]


def download(api, token, payload):
    data = financial(api, token, "/rpc/fetch_evidence",
                     {"p_entity": payload["p_entity"], "p_id": payload["p_command"]})
    return base64.b64decode("".join(data.split()), validate=True) if data else None


class EvidenceContractTest(unittest.TestCase):
    def test_scanner_success_needs_a_complete_bounded_response(self):
        image = png(16)

        def scan(headers, data):
            wire = ("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\n" + headers + "\r\n\r\n").encode()
            sock = Mock()
            sock.makefile.return_value = BytesIO(wire + data)
            reply = HTTPResponse(sock)
            reply.begin()
            client = Mock()
            client.getresponse.return_value = reply
            try:
                return scan_over(client, image, "image/png")
            finally:
                client.close.assert_called_once()

        length = f"Content-Length: {len(image)}"
        self.assertIs(scan(length, image), True)
        for headers, body in ((length, image[:12]), ("", image), (length + "\r\n" + length, image),
                              (length + "\r\nTransfer-Encoding: chunked", image),
                              ("Content-Length: +12", image), (f"Content-Length: {5*MAX+1}", image)):
            with self.subTest(headers=headers):
                with self.assertRaises(Refusal) as failure:
                    scan(headers, body)
                self.assertEqual(failure.exception.status, 503)

    def test_bad_envelope_cannot_call_authority_or_scanner(self):
        def forbidden(*_):
            self.fail("Unexpected service call")
        gate = EvidenceGateway("http://127.0.0.1:1", forbidden, forbidden)
        gate._actor = forbidden
        with self.assertRaises(ValueError):
            EvidenceGateway("https://example.invalid", forbidden)
        doc = {"p_entity": str(uuid4()), "p_document": str(uuid4())}
        payload = attachment(doc, png(16))
        auth = "Bearer fixture"
        self.assertEqual(gate.submit("", json.dumps(payload).encode())[0], 401)
        for changes in ({"p_name": "../x.png"}, {"p_actor": str(uuid4())}, {"scan": True},
                        {"p_name": "photo.pdf"}, {"p_base64": "AA==="}, {"p_name": "essai\n.png"},
                        {"p_kind": "application/pdf"}, {"p_document": None}, {"p_command": "test"},
                        {"p_base64": base64.b64encode(png(16) + bytes(MAX)).decode()}):
            self.assertIn(gate.submit(auth, json.dumps({**payload, **changes}).encode())[0], (413, 422))
        duplicate = json.dumps(payload)[:-1] + ', "p_name":"other.png"}'
        self.assertEqual(gate.submit(auth, duplicate.encode())[0], 422)

    def test_unexpected_scanner_reply_never_approves(self):
        for status, mime, body in ((200, "application/pdf", b"%PDF-altered"),
                                   (200, "image/png", png(16)), (200, "text/html", b"html"),
                                   (302, "application/pdf", b"%PDF-document"), (200, "application/pdf", b"")):
            with self.assertRaises(Refusal):
                validate_response(status, mime, body, "application/pdf", b"%PDF-document")


LOCAL_SERVICES = all(os.environ.get(key) for key in
                     ("BILLING_TEST_CLAMD", "BILLING_TEST_GOTRUE", "BILLING_TEST_POSTGREST"))
if "BILLING_TEST_CLAM_DEFINITIONS" in os.environ and not LOCAL_SERVICES:
    raise RuntimeError("Official checks require local ClamAV, GoTrue and PostgREST")


@unittest.skipUnless(LOCAL_SERVICES, "Configurer les services locaux de recette")
class EvidenceIntakeTest(unittest.TestCase):
    def test_outage_restart_replay_and_restoration(self):
        from scan_lab import MARKER, ScannerLab
        from PIL import Image

        with ScannerLab() as av, ExitStack() as cleanup:
            with start() as lab:
                pg = lab._pg
                original = pg.base
                accounts = list(lab.accounts)
                owner, sam = (sign_in(lab.auth, account) for account in accounts)
                [grant] = financial(lab.rest, owner, "/pilot_access")
                [invoice] = financial(lab.rest, owner, "/invoice_list")
                doc = {"p_entity": grant["entity_id"], "p_document": invoice["id"]}
                token = "Bearer " + owner
                connect = worker_connection(pg)
                gate = EvidenceGateway(lab.rest, connect, av.scan)
                clean = png(768)
                payload = attachment(doc, clean)
                body = json.dumps(payload).encode()

                def send(item):
                    return gate.submit(token, json.dumps(item).encode())

                def count():
                    with pg.connect() as conn:
                        return conn.execute("select count(*) from billing.evidence").fetchone()[0]

                # Closed case, missing access, and direct writes all fail even
                # with a valid user session. No file is sent to clamd yet.
                self.assertEqual(send(payload)[0], 403)
                financial(lab.rest, owner, "/rpc/record_action", {
                    **doc, "p_command": str(uuid4()), "p_kind": "open_case", "p_data": {"type": "dispute"}})
                self.assertEqual(gate.submit("Bearer " + sam, body)[0], 403)
                with self.assertRaisesRegex(RuntimeError, r"HTTP (403|404)$"):
                    financial(lab.rest, owner, "/rpc/store_evidence", payload)
                with self.assertRaises(psycopg.errors.InsufficientPrivilege), pg.connect(
                        role="authenticated", user=grant["account_id"]) as conn:
                    conn.execute("""select billing.store_evidence(%(p_entity)s,%(p_document)s,%(p_command)s,
                                  %(p_name)s,%(p_kind)s,%(p_base64)s)""", payload)
                with self.assertRaises(psycopg.errors.InsufficientPrivilege), connect() as conn:
                    conn.execute("set local role billing_evidence_worker")
                    conn.execute("select bytes from billing.evidence")
                self.assertEqual(av.verdicts, [])

                if not av.official:
                    # The local rule has no date. Exercise stale and future dates too.
                    for age in (None, timedelta(hours=49), timedelta(hours=-1)):
                        av.age = age
                        self.assertEqual(send(payload), (503, {"message": "BILLING_EVIDENCE_UNAVAILABLE"}))
                    self.assertEqual(av.verdicts, [])
                    av.age = timedelta(hours=1)
                av.stop()
                self.assertEqual(send(payload)[0], 503)
                self.assertEqual(count(), 0)
                av.start()
                if av.official:
                    av.check_eicar()
                else:
                    self.assertEqual(send(attachment(doc, clean + MARKER)),
                                     (422, {"message": "BILLING_EVIDENCE_REFUSED"}))
                self.assertTrue(av.verdicts[-1].endswith(b" FOUND"))
                self.assertEqual(send(attachment(doc, b"%PDF-incomplete", "application/pdf", "test.pdf"))[0], 422)
                self.assertEqual(av.verdicts[-1], b"stream: OK")
                self.assertEqual(count(), 0)

                def pause_during_scan(data, kind):
                    approved = av.scan(data, kind)
                    lab.seat(False)
                    return approved

                paused = EvidenceGateway(lab.rest, connect, pause_during_scan)
                self.assertEqual(paused.submit(token, body)[0], 403)
                self.assertEqual(count(), 0)
                lab.seat(True)
                # Same request twice, including after a lost response. Verify
                # that only one original was accepted, without normalization.
                with ThreadPoolExecutor(max_workers=2) as pool:
                    self.assertEqual(list(pool.map(send, [payload, payload])), [(200, payload["p_command"])] * 2)
                self.assertEqual(send({**payload, "p_name": "other.png"})[0], 409)
                self.assertEqual(count(), 1)
                self.assertTrue(download(lab.rest, owner, payload) == clean)
                self.assertIsNone(download(lab.rest, sam, payload))

                pdf = run_node("""import {PDFDocument} from 'pdf-lib';
                  const doc=await PDFDocument.create();doc.addPage().drawText('Document fictif');
                  process.stdout.write(Buffer.from(await doc.save()));""")
                picture = BytesIO()
                Image.new("RGB", (40, 20), color=(170, 140, 50)).save(picture, "JPEG", quality=86)
                files = [(payload, clean),
                         (attachment(doc, pdf, "application/pdf", "Attestation.pdf"), pdf),
                         (attachment(doc, picture.getvalue(), "image/jpeg", "Photo.jpg"), picture.getvalue())]
                for item, _ in files[1:]:
                    self.assertEqual(send(item), (200, item["p_command"]))
                self.assertEqual(count(), 3)
                dump = snapshot(pg, *TRANSIENT)

            self.assertFalse(original.exists())
            target = Cluster()
            cleanup.callback(target.close)
            target.start()
            _, password = restore_snapshot(target, dump)
            auth_password, rest_password = _service_roles(target, password)
            jwt = secrets.token_urlsafe(48)
            auth = _auth(cleanup, target, auth_password, jwt, signup=False)
            new_owner, new_sam = (sign_in(auth, account) for account in accounts)
            api = _rest(cleanup, target, rest_password, jwt, new_owner)
            new = EvidenceGateway(api, worker_connection(target), av.scan)
            self.assertEqual(new.submit(token, body)[0], 401)
            self.assertEqual(new.submit("Bearer " + new_owner, body), (200, payload["p_command"]))
            for item, expected in files:
                restored = download(api, new_owner, item)
                self.assertTrue(restored == expected, "Justificatif modifié à la reprise")
                self.assertIsNone(download(api, new_sam, item))
                self.assertIs(av.scan(restored, item["p_kind"]), True)
            with target.connect() as conn:
                self.assertEqual(conn.execute("""
                    select (select count(*) from billing.evidence), (select count(*) from billing.dispatches),
                           (select count(*) from public.email_logs)""").fetchone(), (3, 0, 0))
