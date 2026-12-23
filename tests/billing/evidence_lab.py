"""Wire the private evidence handler only to disposable loopback fixtures."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import secrets
from threading import Thread

import psycopg
from psycopg import sql

from services.billing.evidence import EvidenceGateway, MAX_BODY


def worker_credentials(pg):
    # This password is generated after every restore. The session has
    # no access to the application, Auth, files or other workers.
    password = secrets.token_urlsafe(32)
    user = "trial_intake_" + secrets.token_hex(6)
    with pg.connect() as admin:
        admin.execute(sql.SQL("create role {} login noinherit password {}").format(
            sql.Identifier(user), sql.Literal(password)))
        admin.execute(sql.SQL("grant billing_evidence_worker to {}").format(sql.Identifier(user)))
    return user, password


def worker_connection(pg):
    user, password = worker_credentials(pg)

    def connect():
        return psycopg.connect(host="127.0.0.1", port=pg.port, dbname="postgres",
                               user=user, password=password, connect_timeout=5,
                               options="-c statement_timeout=10000 -c lock_timeout=3000")
    return connect


class Intake(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        self.connection.settimeout(12)
        length = self.headers.get("Content-Length", "")
        auth = self.headers.get_all("Authorization") or []
        if (self.path != "/rpc/store_evidence" or self.headers.get("Transfer-Encoding")
                or self.headers.get_all("Host") != [f"127.0.0.1:{self.server.server_port}"]
                or self.headers.get_content_type() != "application/json" or len(auth) != 1
                or len(self.headers.get_all("Content-Length") or []) != 1
                or not length.isascii() or not length.isdecimal() or len(length)>7 or int(length)>MAX_BODY):
            status, data = 400, {"message": "BILLING_INVALID_EVIDENCE"}
        else:
            status, data = self.server.intake.submit(auth[0], self.rfile.read(int(length)))
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)


@contextmanager
def serve_intake(pg, rest, scan):
    with ThreadingHTTPServer(("127.0.0.1", 0), Intake) as server:
        server.intake = EvidenceGateway(rest, worker_connection(pg), scan)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/rpc/store_evidence"
        finally:
            server.shutdown()
            thread.join(timeout=10)
