"""One private HTTPS rehearsal. No remote host, user credentials or published port."""
from base64 import b64encode
from contextlib import closing
from datetime import date, timedelta
from hashlib import sha256
from http.client import HTTPSConnection
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import shutil
import ssl
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

from cryptography import x509
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

import phone_backend
from phone_lab import App, HERE, ROOT


class PrivateSite(App):
    # This gate precedes all dispatch, including the phone lab's credential shortcuts.
    BILLING = {"pilot_access", "my_entities", "settings", "customers", "invoice_list", "balances",
               "available_deposits", "history", "evidence_list"}
    PUBLIC = {"profiles", "organization_members", "trainers", "trainer_activity_private",
              "trainer_personal_missions", "trainer_activity_reports"}
    AGENDA = {"get_my_mission_proposals", "get_my_navigation_revalidations", "get_my_trainer_availability",
              "get_my_trainer_commitments_with_mission"}
    RPC = {"mission_options_for_invoice", "directory", "document", "series_preview"}

    def send(self, status, data=b"", mime="application/json", headers=()):
        extra = [("X-Robots-Tag", "noindex, nofollow, noarchive"),
                 ("Content-Security-Policy", "worker-src 'none'; manifest-src 'none'")]
        return super().send(status, data, mime, [*headers, *extra])

    def allowed(self):
        path = self.path.partition("?")[0]
        if self.command == "POST" and path in {"/auth/v1/token", "/auth/v1/logout"}:
            return True
        if self.command == "GET" and path == "/auth/v1/user":
            return True
        if path.startswith("/rest/v1/"):
            name = path.removeprefix("/rest/v1/")
            if self.command == "GET":
                profile = self.headers.get_all("Accept-Profile") or ["public"]
                return ((profile == ["billing_api"] and name in self.BILLING) or
                        (profile == ["public"] and name in self.PUBLIC))
            if self.command != "POST" or not name.startswith("rpc/"):
                return False
            profile = self.headers.get_all("Content-Profile") or ["public"]
            if name in {"rpc/store_evidence", "rpc/fetch_evidence"}:
                return (self.server.intake is not None and path == self.path
                        and profile == ["billing_api"]
                        and self.headers.get_content_type() == "application/json"
                        and len(self.headers.get_all("Authorization") or []) == 1)
            return ((profile == ["billing_api"] and name[4:] in self.RPC) or
                    (profile == ["public"] and name[4:] in self.AGENDA))
        if self.command not in ("GET", "HEAD"):
            return False
        return path in {"/", "/connexion", "/choisir-espace", "/index.html"} or bool(re.fullmatch(
            r"/formateur(?:/[a-z0-9-]+)*|/(?:assets|icons|brand)/[\w.-]+|/(?:favicon\.ico|apple-touch-icon\.png)", path))

    def restricted(self):
        if not self.allowed():
            return self.send(404)
        return super().handle_lab()

    do_GET = do_POST = do_HEAD = do_PATCH = do_DELETE = do_PUT = restricted


def certificate(directory):
    key, cert = directory / "key.pem", directory / "cert.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes", "-days", "1",
                    "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1",
                    "-keyout", key, "-out", cert], check=True, capture_output=True)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert, key)
    public = x509.load_pem_x509_certificate(cert.read_bytes()).public_key()
    spki = public.public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)
    return context, ssl.create_default_context(cafile=str(cert)), b64encode(sha256(spki).digest()).decode()


def check_gate(server, trust):
    def check(method, path, status, **changes):
        conn = HTTPSConnection("127.0.0.1", server.server_port, timeout=6, context=trust)
        try:
            headers = {"Origin": server.origin, "Content-Profile": "billing_api", **changes}
            conn.request(method, path, headers=headers)
            response = conn.getresponse()
            if (response.status != status or response.getheader("Cache-Control") != "private, no-store"
                    or "noindex" not in response.getheader("X-Robots-Tag", "")):
                raise RuntimeError(f"Unexpected response for {method} {path}: {response.status}")
            if status != 200 and response.read():
                raise RuntimeError("Unexpected content on a blocked route")
        finally:
            conn.close()

    check("GET", "/connexion", 200)
    check("GET", "/connexion", 403, Host="example.invalid")
    check("GET", "/connexion", 403, Origin="https://example.invalid")
    check("GET", "/connexion", 403, **{"Sec-Fetch-Site": "cross-site"})
    for index in ("0", "1"):
        check("POST", "/__lab/choose/" + index, 404, **{"X-Phone-Lab": "choose"})
    for path in ("/auth/v1/signup", "/auth/v1/recover", "/auth/v1/invite", "/functions/v1/send",
                 "/rest/v1/rpc/record_action", "/rest/v1/rpc/issue", "/rest/v1/invoice_list"):
        check("POST", path, 404)
    for action in ("store_evidence", "fetch_evidence"):
        path = "/rest/v1/rpc/" + action
        headers = {"Content-Type": "application/json", "Authorization": "Bearer invalid"}
        check("GET", path, 404)
        check("POST", path, 404, **{"Content-Type": "application/json"})
        check("POST", path + "?extra=1", 404, **headers)
        check("POST", path, 404, **headers, **{"Content-Profile": "public"})
        check("POST", path, 404 if server.intake is None else 403, Origin="https://example.invalid", **headers)
        if server.intake is None:
            check("POST", path, 404, **headers)
    for path in ("/sw.js", "/manifest.webmanifest", "/inscription", "/.env", "/key.pem"):
        check("GET", path, 404)
    check("GET", "/rest/v1/invoice_list", 404, **{"Accept-Profile": "public"})
    print("PASS HTTPS · origine contrôlée, raccourcis, inscription, envois et émission bloqués", flush=True)


def check_sessions(server, trust, *, both=False, evidence=None):
    """Repeat the same reads at the server, independently of browser navigation."""
    def call(path, token=None, body=None, schema="billing_api"):
        headers = {"Origin": server.origin, "Content-Type": "application/json"}
        if token:
            headers["Authorization"] = "Bearer " + token
        if path.startswith("/rest/v1/"):
            headers["Content-Profile" if body is not None else "Accept-Profile"] = schema
        with closing(HTTPSConnection("127.0.0.1", server.server_port, timeout=8, context=trust)) as conn:
            conn.request("GET" if body is None else "POST", path,
                         None if body is None else json.dumps(body).encode(), headers)
            reply = conn.getresponse()
            if reply.status // 100 != 2 or reply.getheader("Cache-Control") != "private, no-store":
                raise RuntimeError(f"Private check failed: {path.partition('?')[0]} HTTP {reply.status}")
            data = reply.read()
            return json.loads(data) if data else None

    today = date.today()
    period = {"p_start_day": str(today - timedelta(days=7)), "p_end_day": str(today + timedelta(days=1))}
    query = None
    for index, account in enumerate(server.backend.accounts):
        session = call("/auth/v1/token?grant_type=password", body=account)
        token = session["access_token"]
        try:
            user = call("/auth/v1/user", token)
            if user["email"] != account["email"]:
                raise RuntimeError("Account mismatch")
            agenda = call("/rest/v1/rpc/get_my_trainer_commitments_with_mission", token, period, "public")
            if len(agenda) != (0 if index else 3):
                raise RuntimeError("Unexpected agenda")
            grants = call("/rest/v1/pilot_access", token)
            invoices = call("/rest/v1/invoice_list?select=id,entity_id,number", token)
            if index == 0:
                if (len(grants) != 1 or grants[0]["account_id"] != user["id"] or len(invoices) != 1
                        or invoices[0]["number"] != "QA-0001" or invoices[0]["entity_id"] != grants[0]["entity_id"]):
                    raise RuntimeError("Owner fixture mismatch")
                query = {"p_entity": grants[0]["entity_id"], "p_document": invoices[0]["id"]}
                series = call("/rest/v1/rpc/series_preview", token, {"p_entity": query["p_entity"]})
                if series["next_number"] != "QA-0002":
                    raise RuntimeError("Next number changed")
            elif both:
                if (len(grants) != 1 or grants[0]["account_id"] != user["id"]
                        or grants[0]["permission"] != "owner" or grants[0]["entity_id"] == query["p_entity"]
                        or invoices != []):
                    raise RuntimeError("Unexpected second owner access")
                series = call("/rest/v1/rpc/series_preview", token, {"p_entity": grants[0]["entity_id"]})
                if series["next_number"] != "QA-0001":
                    raise RuntimeError("New issuer inherited another counter")
            elif grants != [] or invoices != []:
                raise RuntimeError("Financial rows outside the pilot")
            record = call("/rest/v1/rpc/document", token, query)
            if index == 0:
                if record["id"] != query["p_document"] or record["snapshot"]["amounts"]["gross"] != 480:
                    raise RuntimeError("Unexpected owner document")
            elif record is not None:
                raise RuntimeError("Document visible outside the pilot")
            if evidence:
                evidence_id, expected = evidence
                contents = call("/rest/v1/rpc/fetch_evidence", token,
                                {"p_entity": query["p_entity"], "p_id": evidence_id})
                if index == 0:
                    if not contents or "".join(contents.split()) != b64encode(expected).decode():
                        raise RuntimeError("Unexpected original")
                elif contents is not None:
                    raise RuntimeError("Evidence visible across accounts")
        finally:
            call("/auth/v1/logout", token, {})
    if both:
        print("PASS HTTPS · deux titulaires, entreprises et compteurs distincts, pièce du premier inaccessible")
    else:
        print("PASS HTTPS · agendas séparés, QA-0002 conservé, aucune facture accessible au second compte")


def enable_second(backend, enabled):
    """The second volunteer also runs a fictional OF. Only mutate this disposable cluster."""
    with backend._pg.connect() as conn:
        if enabled:
            conn.execute("""with org as (
                insert into public.organizations(id,name,slug)
                values (gen_random_uuid(),'Atelier de formation fictif','atelier-double-profil') returning id)
                insert into public.organization_members(organization_id,user_id,role,status)
                select org.id, u.id, 'owner', 'active' from org, auth.users u
                where u.email='sam-test@example.invalid'""")
        changed = conn.execute("""update billing.pilot_seats set enabled=%s where slot=2 and enabled<>%s
            and user_id=(select id from auth.users where email='sam-test@example.invalid')""",
                               (enabled, enabled))
        if changed.rowcount != 1:
            raise RuntimeError("Unexpected second seat")


def check_state(backend):
    with backend._pg.connect() as conn:
        # mission_invoice.sql adds one synthetic OF without credentials for the assignment.
        counts = conn.execute("""select (select count(*) from auth.users),
            (select count(*) from auth.users where email is not null and encrypted_password <> ''),
            (select count(*) from public.trainers), (select count(*) from billing.documents), (select count(*) from billing.dispatches),
            (select count(*) from public.email_logs)""").fetchone()
        queue = conn.execute("select status, attempts from public.mission_response_outbox").fetchall()
        if counts != (3, 2, 2, 1, 0, 0) or queue != [("pending", 0)]:
            raise RuntimeError("Unexpected account, document or delivery state")


def run(*, intake_trial=None, durable=None):
    handler = durable.Handler if durable else PrivateSite
    with TemporaryDirectory() as temp, ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        directory = Path(temp)
        server.origin = f"https://127.0.0.1:{server.server_port}"
        server.site = directory / "private-site"
        server.intake = None
        context, trust, pin = certificate(directory)
        server.socket = context.wrap_socket(server.socket, server_side=True, do_handshake_on_connect=False)
        env = {"PATH": os.environ["PATH"], "HOME": temp}
        mode = "durable-https" if durable else "private-https"
        subprocess.run(["node", str(HERE / "phone_build.mjs"), server.origin, str(server.site), mode],
                       cwd=ROOT, timeout=150, env=env, check=True)
        for name in ("brand/clementplane-logo.svg", "brand/clementplane-symbol.svg", "brand/clementplane-logo-light.svg",
                     "icons/clementplane-icon-32.png", "apple-touch-icon.png", "favicon.ico"):
            dest = server.site / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / "public" / name, dest)
        with phone_backend.start(before_rest=durable.prepare if durable else None) as backend:
            server.backend = backend
            check_state(backend)
            forbidden = [b"__lab/choose", *(a["password"].encode() for a in backend.accounts)]
            for file in server.site.rglob("*"):
                if not file.is_file():
                    continue
                data = file.read_bytes()
                if file.name in {"sw.js", "manifest.webmanifest"} or any(value in data for value in forbidden):
                    raise RuntimeError("Unexpected private build content")
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                check_gate(server, trust)
                def browser(*args):
                    subprocess.run(["node", str(HERE / "mobile_lab.mjs"), "private-https", *args],
                        cwd=ROOT, timeout=130, check=True,
                        env={**env, "CP_LAB_ORIGIN": server.origin, "CP_TEST_SPKI": pin,
                             "PLAYWRIGHT_CHROMIUM_EXECUTABLE": "/usr/bin/chromium",
                             "CP_LAB_ACCOUNTS": json.dumps(backend.accounts)})
                if durable:
                    durable.exercise(backend, browser)
                    check_state(backend)
                    return
                check_sessions(server, trust)
                if intake_trial:
                    evidence = intake_trial(server, trust, browser)
                    enable_second(backend, True)
                    check_sessions(server, trust, both=True, evidence=evidence)
                    check_state(backend)
                    print("PASS HTTPS · original vérifié, autre titulaire refusé, zéro envoi")
                    return
                browser()
                enable_second(backend, True)
                check_sessions(server, trust, both=True)
                browser("dual")
                enable_second(backend, False)
                check_sessions(server, trust)
                browser("suspended")
                check_state(backend)
                print("PASS HTTPS · deux formateurs, une pièce, aucune transmission ni tentative de notification")
            finally:
                server.shutdown()
                thread.join(timeout=8)


if __name__ == "__main__":
    run()
