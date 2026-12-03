"""Private trial with real PostgREST, signed fixture JWTs and an empty disposable database."""
import base64
import hashlib
import hmac
import json
import os
import secrets
import socket
import subprocess
import threading
import tempfile
from pathlib import Path
from urllib.request import build_opener, ProxyHandler
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch
from datetime import timedelta

import httpx
from fastapi import HTTPException

from acceptance import DossierTest, ROOT
import core
import gateway
import worker


def signed(claims, secret):
    def part(value):
        return base64.urlsafe_b64encode(value).decode().rstrip("=")
    head = part(b'{"alg":"HS256","typ":"JWT"}')
    body = part(json.dumps(dict(claims, exp=int(time.time()) + 600)).encode())
    data = head + "." + body
    return data + "." + part(hmac.digest(secret.encode(), data.encode(), "sha256"))


class GatewayTest(DossierTest):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.admin.execute("create role portal_fixture login noinherit; grant anon, authenticated to portal_fixture")
        cls.jwt_key = secrets.token_hex(32)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        env = dict(os.environ, PGRST_DB_URI=f"postgresql://portal_fixture@127.0.0.1:{cls.admin.info.port}/postgres",
                   PGRST_DB_ANON_ROLE="anon", PGRST_DB_SCHEMAS="public", PGRST_JWT_SECRET=cls.jwt_key,
                   PGRST_SERVER_HOST="127.0.0.1", PGRST_SERVER_PORT=str(port))
        rest = subprocess.Popen(["postgrest"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        def stop():
            rest.terminate()
            rest.wait(timeout=10)
        cls.addClassCleanup(stop)
        for _ in range(100):
            try:
                if httpx.get(f"http://127.0.0.1:{port}/", trust_env=False, timeout=.5).status_code == 200:
                    break
                time.sleep(.05)
            except httpx.HTTPError:
                time.sleep(.05)
        else:
            raise RuntimeError("PostgREST did not start")

        class Proxy(BaseHTTPRequestHandler):
            def do_POST(self):
                if not self.path.startswith("/rest/v1/"):
                    self.send_error(404)
                    return
                body = self.rfile.read(int(self.headers["Content-Length"]))
                with httpx.Client(trust_env=False, timeout=30) as client:
                    result = client.post(f"http://127.0.0.1:{port}"+self.path.removeprefix("/rest/v1"),
                                         content=body, headers={k:v for k,v in self.headers.items()
                                                               if k.lower() not in ("host", "content-length")})
                self.send_response(result.status_code)
                self.send_header("Content-Type","application/json")
                self.end_headers()
                self.wfile.write(result.content)

            def log_message(self, *args):
                pass

        proxy = ThreadingHTTPServer(("127.0.0.1",0), Proxy)
        thread = threading.Thread(target=proxy.serve_forever, daemon=True)
        thread.start()
        cls.addClassCleanup(proxy.server_close)
        cls.addClassCleanup(proxy.shutdown)
        tokens = {kind:secrets.token_hex(32) for kind in ("portal","worker")}
        for kind, token in tokens.items():
            cls.admin.execute("insert into dossier.gateway_tokens values (%s,%s)", (kind,hashlib.sha256(token.encode()).digest()))
        cls.enterClassContext(patch.dict(os.environ, DOSSIER_DB_TRANSPORT="postgrest",
            DOSSIER_API_GATEWAY_TOKEN=tokens["portal"], DOSSIER_WORKER_GATEWAY_TOKEN=tokens["worker"],
            SUPABASE_URL=f"http://127.0.0.1:{proxy.server_port}", SUPABASE_PUBLISHABLE_KEY="sb_publishable_fixture"))

    def setUp(self):
        def add_jwt(request):
            key = request.headers.get("Authorization", "").removeprefix("Bearer ")
            if gateway.gateway_mode() and key and key in self.logins:
                uid, sid, aal = self.logins[key]
                request.headers["Authorization"] = "Bearer " + signed(
                    {"sub":str(uid),"session_id":str(sid),"role":"authenticated","aal":aal}, self.jwt_key)
        self.client.event_hooks["request"].append(add_jwt)
        self.addCleanup(self.client.event_hooks["request"].remove, add_jwt)
        super().setUp()

    def test_gateway_boundaries_and_session(self):
        with patch.dict(os.environ, DOSSIER_DSN="invalid and unused"):
            self.req("upload", self.b)
            self.req("overview",user=self.of,status=404)
        with patch.dict(os.environ, DOSSIER_API_GATEWAY_TOKEN=os.environ["DOSSIER_WORKER_GATEWAY_TOKEN"]):
            self.req("overview",status=503)
        with patch.dict(os.environ, DOSSIER_WORKER_GATEWAY_TOKEN=os.environ["DOSSIER_API_GATEWAY_TOKEN"]):
            with self.assertRaises(HTTPException):
                gateway.rpc("worker","claim",{})
        with patch.dict(os.environ, SUPABASE_PUBLISHABLE_KEY="sb_secret_fixture"):
            self.req("overview", status=503)
        self.req("overview",user="unsigned",status=401)
        self.req("worker", user=self.owner, status=404)
        self.admin.execute("insert into public.platform_admins values(%s)", (self.owner,))
        self.req("overview", status=403)
        self.admin.execute("delete from public.platform_admins where user_id=%s", (self.owner,))
        self.admin.execute("delete from auth.sessions where user_id=%s",(self.owner,))
        self.req("overview",status=404)
        with self.assertRaises(HTTPException):
            gateway.rpc("guest","unlisted",{})
        token = self.admin.execute("delete from dossier.gateway_tokens where purpose='portal' returning fingerprint").fetchone()[0]
        try:
            with self.assertRaises(HTTPException):
                gateway.rpc("guest","health",{})
            self.assertEqual(gateway.rpc("worker","health",{}), {"scope":"worker"})
        finally:
            self.admin.execute("insert into dossier.gateway_tokens values('portal',%s)", (token,))
        for name in ("anon","authenticated"):
            self.assertFalse(self.admin.execute("select has_schema_privilege(%s,'dossier','usage')",(name,)).fetchone()[0])

    def test_guest_guess_limits_and_legacy_validators(self):
        # Invitations and challenges created with the earlier transport remain usable.
        with patch.dict(os.environ, DOSSIER_DB_TRANSPORT="postgres"):
            self.req("upload", self.b)
            sid = self.share(True)
            self.req("request-code", {"link":core.invitation(sid)})
        worker.maintain_gateway()
        nonce = self.admin.execute("select nonce from dossier.challenges where share_id=%s",(sid,)).fetchone()[0]
        link = {"link":core.invitation(sid)}
        ticket = self.req("verify-code", dict(link,code=core.code(nonce))).json()
        self.assertEqual(self.req("guest-list", ticket).json()[0]["id"], self.doc)
        self.admin.execute("update dossier.sessions set expires=now() where share_id=%s",(sid,))
        self.req("guest-list", ticket, status=404)
        self.admin.execute("update dossier.limits set started=now()-interval '2 minutes' where key=%s", ("otp/cooldown/"+sid,))
        self.req("request-code", link)
        worker.maintain_gateway()
        nonce = self.admin.execute("select nonce from dossier.challenges where share_id=%s",(sid,)).fetchone()[0]
        for _ in range(5):
            self.req("verify-code",dict(link,code="invalid"),status=403)
        self.req("verify-code", dict(link,code=core.code(nonce)),status=403)
        self.assertEqual(self.admin.execute("select attempts from dossier.challenges where share_id=%s",(sid,)).fetchone()[0],5)

    def test_operator_connection_probe(self):
        from recette import raccorder_vps as setup

        client = build_opener(ProxyHandler({}), setup.DirectOnly())
        key = os.environ["SUPABASE_PUBLISHABLE_KEY"]
        with tempfile.TemporaryDirectory() as tmp, patch.object(setup, "PROJECT", os.environ["SUPABASE_URL"]):
            directory = Path(tmp)
            for scope, (_, channel) in setup.SCOPES.items():
                with self.subTest(scope=scope):
                    token = setup.service_token(directory, scope)
                    self.assertEqual(setup.service_token(directory, scope), token)
                    self.assertFalse(setup.health(client, key, token, channel, scope))
                    fingerprint = hashlib.sha256(token.encode()).digest()
                    original = self.admin.execute(
                        "select fingerprint from dossier.gateway_tokens where purpose=%s", (scope,)
                    ).fetchone()[0]
                    self.admin.execute("update dossier.gateway_tokens set fingerprint=%s where purpose=%s", (fingerprint, scope))
                    try:
                        self.assertTrue(setup.health(client, key, token, channel, scope))
                        other = "worker" if scope == "portal" else "portal"
                        self.assertFalse(setup.health(client, key, token, setup.SCOPES[other][1], other))
                    finally:
                        self.admin.execute("update dossier.gateway_tokens set fingerprint=%s where purpose=%s", (original, scope))

    def test_hosted_private_trial(self):
        from acceptance import pdf_sample
        from recette.essai_comptes import AGREEMENT, exercise

        trial = "0123456789ab"
        self.admin.execute("update organizations set name=%s where id=%s", ("OF de recette "+trial, self.org))
        with patch.dict(os.environ, DOSSIER_AGREEMENT_SHA256=AGREEMENT):
            exercise(self.req, self.owner, self.of, trial, pdf_sample())
            self.assertEqual(self.req("overview").json()["documents"], [])

    def test_gateway_reminder(self):
        expiry = str(core.today() + timedelta(days=30))
        self.req("upload", dict(self.b, expiry_mode="dated", expiry=expiry))
        worker.maintain_gateway()
        worker.maintain_gateway()
        reminders = self.req("overview").json()["reminders"]
        self.assertEqual([(r["days_before"], r["version_id"]) for r in reminders], [(30, self.version)])
        self.req("edit", dict(self.b, previous=self.version, expiry_mode="none"))
        self.assertEqual(self.req("overview").json()["reminders"], [])
        self.req("delete", {"doc":self.doc,"previous":self.version})
        self.assertEqual(self.req("overview").json()["documents"], [])

    def test_file_confirm_rechecks_after_decryption(self):
        self.req("upload", self.b)
        sid = self.share()
        def revoke_before_response(row, body):
            self.req("revoke", {"share":sid})
            return None
        with patch("api.file_response", side_effect=revoke_before_response):
            self.req("file", {"doc":self.doc, "version":self.version, "share":sid,
                              "org":str(self.org),"download":True}, self.of, 404)
        self.assertEqual(self.admin.execute("select count(*) from dossier.events where share_id=%s and action='download'",(sid,)).fetchone()[0],0)


if __name__ == "__main__":
    cases = ["gateway_boundaries_and_session", "versioned_agreement_before_first_upload", "upload_and_owner_controls",
             "org_access_and_versions", "org_download_after_revocation", "inbox_scopes_documents_to_org_and_directory_trainer", "guest_follows_mailed_invitation_and_code",
             "organization_mail_opens_the_sharers_profile",
             "guest_guess_limits_and_legacy_validators", "simultaneous_identical_deposits_store_one_version",
             "simultaneous_replacements_preserve_winner_and_notify_once", "two_large_documents_survive_parallel_uploads",
             "scanner_outage_and_retry", "gateway_reminder", "file_confirm_rechecks_after_decryption", "operator_connection_probe", "hosted_private_trial"]
    unittest.main(defaultTest=["GatewayTest.test_"+name for name in cases], verbosity=2)
