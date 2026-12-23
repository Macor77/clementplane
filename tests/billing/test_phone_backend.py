"""Integration check for the two disposable phone profiles. No HTTP mocking."""
import base64
from datetime import date, timedelta
import hashlib
import hmac
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import json
import os
import struct
from threading import Thread
import time
import unittest

from phone_lab import App

from phone_backend import start, _request


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE") and os.environ.get("BILLING_TEST_POSTGREST"),
                     "Configurer GoTrue et PostgREST de recette")
class PhoneBackendTest(unittest.TestCase):
    def test_owner_and_excluded_trainer(self):
        with start() as lab:
            self.assertNotEqual(lab.auth, lab.rest)
            self.assertEqual(len(lab.accounts), 2)
            self.assertTrue(_request(lab.auth, "/settings")["disable_signup"])
            users = []
            for fields, given_name in zip(lab.accounts, ("Alex", "Sam")):
                session = _request(lab.auth, "/token?grant_type=password", data=fields)
                token = session["access_token"]
                uid = _request(lab.auth, "/user", token=token)["id"]
                self.assertEqual(session["user"]["id"], uid)
                users.append((uid, token))
                self.assertEqual(_request(lab.rest, f"/profiles?id=eq.{uid}&select=first_name", token=token),
                                 [{"first_name": given_name}])
                self.assertEqual(_request(lab.rest, f"/trainers?user_id=eq.{uid}&select=prenom,nom", token=token),
                                 [{"prenom": given_name, "nom": "Exemple"}])
                members = "/organization_members?select=id,role,status,joined_at,organization:organizations(id,name,legal_name,slug,logo_url,status)"
                self.assertEqual(_request(lab.rest, members + f"&user_id=eq.{uid}&status=eq.active", token=token), [])
            [(owner, first), (peer, second)] = users
            self.assertNotEqual(owner, peer)

            def finance(token, path, body=None):
                return _request(lab.rest, path, data=body, token=token, schema="billing_api")

            def agenda(token):
                span = {"p_start_day": str(date.today() - timedelta(days=7)),
                        "p_end_day": str(date.today() + timedelta(days=1))}
                return _request(lab.rest, "/rpc/get_my_trainer_commitments_with_mission", data=span, token=token)

            [grant] = finance(first, "/pilot_access")
            self.assertEqual(grant["account_id"], owner)
            [invoice] = finance(first, "/invoice_list")
            self.assertEqual(invoice["number"], "QA-0001")
            query = {"p_entity": grant["entity_id"], "p_document": invoice["id"]}
            self.assertEqual(finance(first, "/rpc/document", query)["snapshot"]["amounts"]["gross"], 480)
            self.assertEqual(len(agenda(first)), 3)
            self.assertEqual(agenda(second), [])
            with self.assertRaisesRegex(RuntimeError, r"HTTP 403$"):
                finance(first, "/rpc/export_entity", {"p_entity": grant["entity_id"]})
            for enabled in (False, True):
                lab.seat(enabled)
                self.assertEqual(len(agenda(first)), 3)
                self.assertEqual(finance(second, "/pilot_access"), [])
                self.assertEqual(finance(second, "/invoice_list"), [])
                self.assertIsNone(finance(second, "/rpc/document", query))
                self.assertEqual(finance(first, "/pilot_access"), [grant] if enabled else [])
                self.assertEqual(finance(first, "/invoice_list"), [invoice] if enabled else [])
            for _, token in users:
                _request(lab.auth, "/logout", data={}, token=token)
        with self.assertRaisesRegex(RuntimeError, "closed"):
            lab.seat(True)

    def test_owner_totp_and_paged_export_through_phone_gateway(self):
        with start() as lab, ThreadingHTTPServer(("127.0.0.1", 0), App) as server:
            server.backend = lab
            server.origin = f"http://127.0.0.1:{server.server_port}"
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                self._totp_export(server)
            finally:
                server.shutdown()
                thread.join(timeout=5)

    def _totp_export(self, server):
        def send(path, token=None, body=None, *, status=200, origin=server.origin):
            headers = {"Content-Type": "application/json", "Origin": origin}
            method = "POST" if body is not None else "GET"
            if token:
                headers["Authorization"] = "Bearer " + token
            if path.startswith("/rest/v1/"):
                headers["Content-Profile" if method == "POST" else "Accept-Profile"] = "billing_api"
            conn = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
            try:
                conn.request(method, path, None if body is None else json.dumps(body).encode(), headers)
                reply = conn.getresponse()
                self.assertEqual(reply.status, status)
                self.assertEqual(reply.getheader("Cache-Control"), "private, no-store")
                data = reply.read()
                return json.loads(data) if data else None
            finally:
                conn.close()

        tokens = [send("/auth/v1/token?grant_type=password", body=fields)["access_token"]
                  for fields in server.backend.accounts]
        first, other = tokens
        [grant] = send("/rest/v1/pilot_access", first)
        company = {"p_entity": grant["entity_id"]}
        begin = "/rest/v1/rpc/export_begin"
        page = "/rest/v1/rpc/export_page"
        send(begin, first, company, status=403)
        factors = "/auth/v1/factors"
        enroll = {"factor_type": "totp", "friendly_name": "Essai local"}
        send(factors, other, enroll, status=403)
        send(factors, first, enroll, origin="https://invalid.example", status=403)
        send(factors, first, {"factor_type": "phone"}, status=403)
        send(factors, first, status=403)
        # Retry after an abandoned enrollment, without persisting or displaying that factor.
        send(factors, first, enroll)
        factor = send(factors, first, {**enroll, "friendly_name": "Deuxième essai"})
        endpoint = factors + "/" + factor["id"]
        send(endpoint + "/challenge", other, {}, status=403)
        challenge = send(endpoint + "/challenge", first, {"factorId": factor["id"]})["id"]
        secret = factor["totp"]["secret"]
        seed = base64.b32decode(secret + "=" * (-len(secret) % 8))
        digest = hmac.new(seed, struct.pack(">Q", int(time.time()) // 30), hashlib.sha1).digest()
        offset = digest[-1] & 15
        value = struct.unpack(">I", digest[offset:offset+4])[0] & 0x7fffffff
        verified = send(endpoint + "/verify", first,
                        {"challenge_id": challenge, "code": str(value % 1000000).zfill(6)})["access_token"]

        ticket = send(begin, verified, company)
        self.assertEqual(ticket["entity_id"], grant["entity_id"])
        [ref] = ticket["bundle"]["documents"]
        [archive] = ticket["bundle"]["archives"]
        parts = [("documents", ref), ("archives", archive["base64"])]
        request = {**company, "p_export": ticket["export_id"], "p_items": []}
        for kind, item in parts:
            request["p_items"] = [{"section": kind, "id": item["id"], "length": item["bytes"],
                                   "offset": 0, "sha256": item["sha256"]}]
            [entry] = send(page, verified, request)["items"]
            raw = base64.b64decode(entry["base64"].replace("\n", ""), validate=True)
            self.assertEqual(hashlib.sha256(raw).hexdigest(), item["sha256"])
            data = json.loads(raw)
            self.assertEqual(data["number"], "QA-0001")
        request["p_items"] = []
        self.assertEqual(send(page, verified, request)["items"], [])
        send(page, other, request, status=403)
        server.backend.seat(False)
        send(page, verified, request, status=403)
