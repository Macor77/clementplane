"""One private HTTPS rehearsal. No remote host, user credentials or published port."""
from base64 import b64encode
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
    PUBLIC = {"profiles", "organization_members", "trainers", "missions", "mission_trainers",
              "trainer_personal_missions", "trainer_availabilities", "organizations"}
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
            return (self.command == "POST" and self.headers.get_all("Content-Profile") == ["billing_api"]
                    and name.startswith("rpc/") and name[4:] in self.RPC)
        if self.command not in ("GET", "HEAD"):
            return False
        return path in {"/", "/connexion", "/index.html"} or bool(re.fullmatch(
            r"/formateur(?:/[a-z0-9-]+)*|/(?:assets|icons|brand)/[\w.-]+|/(?:favicon.ico|apple-touch-icon.png)", path))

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
                 "/rest/v1/rpc/store_evidence", "/rest/v1/rpc/issue", "/rest/v1/invoice_list"):
        check("POST", path, 404)
    for path in ("/sw.js", "/manifest.webmanifest", "/inscription", "/.env", "/key.pem"):
        check("GET", path, 404)
    check("GET", "/rest/v1/invoice_list", 404, **{"Accept-Profile": "public"})
    print("PASS HTTPS · origine, raccourcis, inscription, envois et écritures bloqués", flush=True)


def check_state(backend):
    with backend._pg.connect() as conn:
        counts = conn.execute("""select (select count(*) from auth.users),
            (select count(*) from billing.documents), (select count(*) from billing.dispatches),
            (select count(*) from public.email_logs)""").fetchone()
        queue = conn.execute("select status, attempts from public.mission_response_outbox").fetchall()
        if counts != (2, 1, 0, 0) or queue != [("pending", 0)]:
            raise RuntimeError("Unexpected account, document or delivery state")


def run():
    with TemporaryDirectory() as temp, ThreadingHTTPServer(("127.0.0.1", 0), PrivateSite) as server:
        directory = Path(temp)
        server.origin = f"https://127.0.0.1:{server.server_port}"
        server.site = directory / "private-site"
        server.intake = None
        context, trust, pin = certificate(directory)
        server.socket = context.wrap_socket(server.socket, server_side=True, do_handshake_on_connect=False)
        env = {"PATH": os.environ["PATH"], "HOME": temp}
        subprocess.run(["node", str(HERE / "phone_build.mjs"), server.origin, str(server.site), "private-https"],
                       cwd=ROOT, timeout=150, env=env, check=True)
        for name in ("brand/clementplane-logo.svg", "brand/clementplane-symbol.svg", "brand/clementplane-logo-light.svg",
                     "icons/clementplane-icon-32.png", "apple-touch-icon.png", "favicon.ico"):
            dest = server.site / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / "public" / name, dest)
        with phone_backend.start() as backend:
            server.backend = backend
            check_state(backend)
            forbidden = [b"/__lab/choose/", b"__lab/choose", *(a["password"].encode() for a in backend.accounts)]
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
                subprocess.run(["node", str(HERE / "mobile_lab.mjs"), "private-https"], cwd=ROOT, timeout=130,
                    check=True, env={**env, "CP_LAB_ORIGIN": server.origin, "CP_TEST_SPKI": pin,
                                     "PLAYWRIGHT_CHROMIUM_EXECUTABLE": "/usr/bin/chromium",
                                     "CP_LAB_ACCOUNTS": json.dumps(backend.accounts)})
                check_state(backend)
                print("PASS HTTPS · deux comptes, une pièce, aucune transmission ni tentative de notification")
            finally:
                server.shutdown()
                thread.join(timeout=8)


if __name__ == "__main__":
    run()
