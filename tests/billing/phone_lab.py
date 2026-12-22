"""One disposable phone rehearsal, all processes bound to IPv4 loopback."""
import argparse
from contextlib import ExitStack, contextmanager
from datetime import timedelta
import errno
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import re
import subprocess
import tempfile
from threading import Thread
from urllib.parse import urlsplit

from cluster import ROOT
import phone_backend
import phone_usb
from evidence_lab import worker_connection
from services.billing.evidence import EvidenceGateway, MAX_BODY

HERE = Path(__file__).parent.resolve()
LIMIT = 1024 * 1024
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "worker-src 'self'; manifest-src 'self'; img-src 'self' data: blob:; "
       "font-src 'self'; connect-src 'self'; frame-src blob:; object-src 'none'; "
       "base-uri 'none'; frame-ancestors 'none'; form-action 'self'")


UUID = r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}"


def totp_body(action, body):
    """Restrict the lab to the TOTP subset used by the local Supabase SDK."""
    if not body or len(body) > 1024:
        return None
    try:
        args = json.loads(body)
    except (ValueError, RecursionError):
        return None
    if not isinstance(args, dict):
        return None
    if action == "factors":
        if args.get("factor_type") != "totp" or set(args) - {"factor_type", "issuer", "friendly_name"}:
            return None
        if not all(isinstance(s, str) and 0 < len(s) <= 128 for s in args.values()):
            return None
    else:
        match = re.fullmatch(rf"factors/({UUID})/(challenge|verify)", action)
        if not match:
            return None
        if match[2] == "challenge":
            if args not in ({}, {"factorId": match[1]}):
                return None
        elif (set(args) != {"challenge_id", "code"}
              or not isinstance(args["challenge_id"], str) or not re.fullmatch(UUID, args["challenge_id"])
              or not isinstance(args["code"], str) or not re.fullmatch(r"[0-9]{6}", args["code"])):
            return None
    return json.dumps(args).encode()


class App(BaseHTTPRequestHandler):
    def log_message(self, *_):
        # Never record URLs, response content, tokens or passwords.
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def send(self, status, data=b"", mime="application/json", headers=()):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        for key, value in headers:
            self.send_header(key, value)
        try:
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            # The browser may cancel a fetch while traversing its history.
            self.close_connection = True

    def api(self, base, path, body):
        # Only the two live services just started by this run. No redirects.
        u = urlsplit(base)
        if u.scheme != "http" or u.hostname != "127.0.0.1" or not u.port:
            return self.send(503)
        headers = {key: self.headers[key] for key in
                   ("Authorization", "Accept", "Accept-Profile", "Content-Profile", "Range",
                    "Range-Unit", "Prefer", "Content-Type", "X-Supabase-Api-Version")
                   if key in self.headers}
        if any(headers.get(k, "public") not in {"public", "billing_api"}
               for k in ("Accept-Profile", "Content-Profile")):
            return self.send(403)
        conn = HTTPConnection("127.0.0.1", u.port, timeout=15)
        try:
            conn.request(self.command, path, body, headers)
            reply = conn.getresponse()
            if 300 <= reply.status < 400:
                return self.send(502)
            keep = [(k, v) for k, v in reply.getheaders() if k.lower() in {
                "content-range", "content-profile", "preference-applied", "x-total-count"}]
            data = reply.read(16 * LIMIT + 1)
            if len(data) > 16 * LIMIT:
                return self.send(502)
            return self.send(reply.status, data, reply.getheader("Content-Type", "application/json"), keep)
        except (OSError, HTTPException):
            return self.send(503)
        finally:
            conn.close()

    def handle_lab(self):
        srv = self.server
        if self.headers.get_all("Host") != [srv.origin[7:]] or self.headers.get("Transfer-Encoding"):
            return self.send(403)
        if self.headers.get("Sec-Fetch-Site", "none") not in ("same-origin", "none"):
            return self.send(403)
        if self.headers.get("Origin", srv.origin) != srv.origin:
            return self.send(403)
        if self.command not in ("GET", "HEAD") and self.headers.get_all("Origin") != [srv.origin]:
            return self.send(403)
        raw = self.headers.get("Content-Length", "0")
        evidence = self.path == "/rest/v1/rpc/store_evidence"
        if (len(self.headers.get_all("Content-Length") or []) > 1 or not raw.isascii()
                or not raw.isdigit() or len(raw)>8 or int(raw)>(MAX_BODY if evidence else LIMIT)):
            return self.send(413)
        body = self.rfile.read(int(raw)) if int(raw) else None
        url = urlsplit(self.path)
        path = url.path
        if url.scheme or url.netloc or not re.fullmatch(r"/[A-Za-z0-9._/-]*", path) or ".." in path or "//" in path:
            return self.send(404)
        if path.startswith("/__lab/"):
            if (self.command != "POST" or self.headers.get("X-Phone-Lab") != "choose"
                    or path not in ("/__lab/choose/0", "/__lab/choose/1")):
                return self.send(403)
            account = srv.backend.accounts[int(path[-1])]
            return self.send(200, json.dumps(account).encode())
        if path.startswith("/auth/v1/"):
            action = path[9:]
            if action == "factors" or action.startswith("factors/"):
                if self.command != "POST" or url.query or self.headers.get_content_type() != "application/json":
                    return self.send(403)
                auth = self.headers.get_all("Authorization") or []
                payload = totp_body(action, body)
                if (payload is None or len(auth) != 1 or not auth[0].startswith("Bearer ")
                        or not srv.backend.can_enroll(auth[0][7:])):
                    return self.send(403)
                return self.api(srv.backend.auth, "/" + action, payload)
            if (self.command, action) not in {("GET","user"), ("POST","token"), ("POST","logout")}:
                return self.send(403)
            if action == "token":
                if url.query not in ("grant_type=password", "grant_type=refresh_token"):
                    return self.send(403)
                if url.query == "grant_type=password":
                    try:
                        identity = json.loads(body or b"{}").get("email")
                    except (ValueError, AttributeError):
                        return self.send(400)
                    if identity not in {a["email"] for a in srv.backend.accounts}:
                        return self.send(403)
            return self.api(srv.backend.auth, self.path[len("/auth/v1"):], body)
        if path == "/rest/v1/rpc/store_evidence":
            auth = self.headers.get_all("Authorization") or []
            if (not evidence or self.command != "POST" or len(auth) != 1
                    or self.headers.get_content_type() != "application/json"
                    or self.headers.get_all("Content-Profile") != ["billing_api"]):
                return self.send(403)
            if srv.intake is None:
                return self.send(503, b'{"message":"BILLING_EVIDENCE_UNAVAILABLE"}')
            status, value = srv.intake.submit(auth[0], body)
            return self.send(status, json.dumps(value).encode())
        if path.startswith("/rest/v1/"):
            if not re.fullmatch(r"/rest/v1/(?:rpc/)?[a-z][a-z0-9_]*", path):
                return self.send(404)
            return self.api(srv.backend.rest, self.path[len("/rest/v1"):], body)
        if path.startswith("/functions/v1/"):
            # Neither a provider nor an Edge Function is connected to this lab.
            return self.send(200, b'{"mode":"disabled","status":"disconnected"}')
        if self.command not in ("GET", "HEAD"):
            return self.send(405)
        file = (srv.site / path[1:]).resolve()
        if not file.is_relative_to(srv.site):
            return self.send(404)
        if not file.is_file():
            if "." in file.name:
                return self.send(404)
            file = srv.site / "index.html"
        mime = mimetypes.guess_type(str(file))[0] or "application/octet-stream"
        if file.suffix == ".webmanifest":
            mime = "application/manifest+json"
        return self.send(200, file.read_bytes(), mime)

    do_GET = do_POST = do_HEAD = do_PATCH = do_DELETE = do_PUT = handle_lab


@contextmanager
def serve(port):
    try:
        listener = ThreadingHTTPServer(("127.0.0.1", port), App)
    except OSError as error:
        if error.errno == errno.EADDRINUSE:
            raise SystemExit(f"Le port {port} est déjà utilisé sur ce poste. Ferme l’autre essai avant de relancer.") from None
        raise
    with listener as server, tempfile.TemporaryDirectory() as folder:
        server.origin = f"http://127.0.0.1:{server.server_port}"
        server.site = Path(folder).resolve() / "phone-site"
        subprocess.run(["node", str(HERE / "phone_build.mjs"), server.origin, str(server.site)],
                       check=True, cwd=ROOT, timeout=150, env={"PATH": os.environ["PATH"]})
        if not (server.site / "sw.js").is_file():
            raise RuntimeError("Missing PWA worker")
        with phone_backend.start() as backend, ExitStack() as stack:
            server.backend = backend
            server.intake = None
            if os.environ.get("BILLING_TEST_CLAMD") or "BILLING_TEST_CLAM_DEFINITIONS" in os.environ:
                from scan_lab import ScannerLab
                lab = stack.enter_context(ScannerLab())
                if not lab.official:
                    lab.age = timedelta(hours=1)
                server.intake = EvidenceGateway(backend.rest, worker_connection(backend._pg), lab.scan)
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                yield server
            finally:
                server.shutdown()
                thread.join(timeout=10)


def check_origin(server):
    for changes in ({"Host": "invalid.example"}, {"Origin": "https://invalid.example"},
                    {"Sec-Fetch-Site": "cross-site"}, {"X-Phone-Lab": ""}):
        conn = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
        try:
            headers = {"Origin": server.origin, "X-Phone-Lab": "choose", **changes}
            conn.request("POST", "/__lab/choose/0", headers=headers)
            if conn.getresponse().status != 403:
                raise RuntimeError("Unexpected origin or headers accepted")
        finally:
            conn.close()


def interactive(usb):
    cable = phone_usb.Cable() if usb else None
    print("Préparation de l’essai local avec deux comptes fictifs…")
    with serve(phone_usb.PORT) as server:
        check_origin(server)
        try:
            if cable:
                cable.connect()
                print("Redirection USB vérifiée. Après une coupure, rebranche le même téléphone et saisis u.")
            else:
                print("Relie le port 4279 du téléphone à 127.0.0.1:4279 avec la redirection de Chrome.")
            print("Dans Chrome sur le téléphone, ouvre " + server.origin + "/connexion")
            print("Vérifie le bandeau « Essai local · Données fictives ». Utilise les boutons Alex et Sam.")
            if server.intake:
                print("Justificatifs fictifs uniquement. Le scanner de recette est actif.")
            else:
                print("Dépôt des justificatifs fermé sur ce poste. Scanner de recette absent.")
            reconnect = "[u] Reconnecter le téléphone   " if cable else ""
            while True:
                action = input("[s] Suspendre Alex   [r] Rétablir Alex   " + reconnect + "[q] Quitter   ").strip().lower()
                if action == "q":
                    return
                if action in ("s", "r"):
                    server.backend.seat(action == "r")
                    print("Accès rétabli." if action == "r" else "Accès suspendu.")
                elif action == "u" and cable:
                    try:
                        cable.connect()
                        print("Redirection USB vérifiée. Actualise la page sur le téléphone.")
                    except phone_usb.UsbError as error:
                        print(error)
        except (EOFError, KeyboardInterrupt):
            return
        finally:
            if cable:
                try:
                    cable.close()
                except phone_usb.UsbError as error:
                    print(error)
                    print("Retrait non vérifié. Débranche le câble USB du téléphone d’essai.")


def main(argv=None):
    parser = argparse.ArgumentParser(description="Essai local sur téléphone. Sans option, redirige le port manuellement dans Chrome.")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--usb", action="store_true", help="Relier un téléphone Android par USB avec ADB")
    modes.add_argument("--check", action="store_true", help="Vérifier le parcours dans Chromium sans téléphone")
    args = parser.parse_args(argv)
    if args.check:
        # Enrollment belongs to one isolated phone exercise. A second device
        # gets a fresh account, never the first device's factor or session.
        for mode in ("mobile", "desktop"):
            with serve(0) as server:
                env = {"PATH": os.environ["PATH"], "HOME": os.environ["HOME"], "CP_LAB_ORIGIN": server.origin,
                       "CP_LAB_ACCOUNTS": json.dumps(server.backend.accounts)}
                if os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE"):
                    env["PLAYWRIGHT_CHROMIUM_EXECUTABLE"] = os.environ["PLAYWRIGHT_CHROMIUM_EXECUTABLE"]
                check_origin(server)
                subprocess.run(["node", str(HERE / "mobile_lab.mjs"), mode],
                               env=env, cwd=ROOT, timeout=140, check=True)
        return
    try:
        interactive(args.usb)
    except phone_usb.UsbError as error:
        raise SystemExit(str(error)) from None


if __name__ == "__main__":
    main()
