"""Private intake for the isolated billing trial. Never trust a client scan result.

Authenticate via the local PostgREST instance both before and after the
potentially slow scan. A separate restricted worker writes the exact bytes
which were examined. Its SQL function rechecks permissions and the case.
"""
import base64
from contextlib import closing, contextmanager
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import re
import socket
from urllib.parse import urlsplit
from uuid import UUID

import psycopg

MAX = 1 << 20
MAX_BODY = 4 * ((MAX + 2) // 3) + 4096
KEYS = ("p_entity", "p_document", "p_command")
TYPES = {"application/pdf": b"%PDF-", "image/png": b"\x89PNG\r\n\x1a\n", "image/jpeg": b"\xff\xd8\xff"}
INVALID = "BILLING_INVALID_EVIDENCE"
UNAVAILABLE = "BILLING_EVIDENCE_UNAVAILABLE"
DENIED = "BILLING_ACCESS_DENIED"


class Refusal(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def _unique(items):
    result = dict(items)
    if len(items) != len(result):
        raise ValueError("Duplicate field")
    return result


def _parse(body):
    if not body or len(body) > MAX_BODY:
        raise Refusal(413, INVALID)
    try:
        payload = json.loads(body.decode("utf-8"), object_pairs_hook=_unique)
        if (type(payload) is not dict or set(payload) != {*KEYS, "p_name", "p_kind", "p_base64"}
                or any(type(value) is not str for value in payload.values())):
            raise ValueError()
        ids = {key: str(UUID(payload[key])) for key in KEYS}
        name, kind, encoded = payload["p_name"], payload["p_kind"], payload["p_base64"]
        if (not name.strip() or len(name) > 160 or re.search(r"[\\/\x00-\x1f\x7f-\x9f]", name)
                or kind not in TYPES or not name.casefold().endswith({
                    "application/pdf": (".pdf",), "image/png": (".png",), "image/jpeg": (".jpg", ".jpeg")
                }[kind])):
            raise ValueError()
        name.encode("utf-8")
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > MAX or not raw.startswith(TYPES[kind]) or base64.b64encode(raw).decode() != encoded:
            raise ValueError()
        return ids, name, kind, raw
    except (ValueError, RecursionError):
        raise Refusal(422, INVALID) from None


class _Socket(HTTPConnection):
    def __init__(self, path):
        super().__init__("localhost", timeout=36)
        self.path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.path)


def validate_response(status, mime, content, kind, original):
    if status in (413, 422):
        raise Refusal(422, "BILLING_EVIDENCE_REFUSED")
    if status != 200 or mime not in TYPES or not content.startswith(TYPES[mime]) or len(content) > 5 * MAX:
        raise Refusal(503, UNAVAILABLE)
    if mime != kind:
        raise Refusal(422, INVALID)
    # The dossier parser normalizes images. Evidence retains the original
    # bytes that ClamAV examined. PDFs must pass without any repair.
    if mime == "application/pdf" and content != original:
        raise Refusal(503, UNAVAILABLE)
    return True


def scan_private(raw, kind):
    """The scanner receives no filename, user identity, invoice ID or access token."""
    return scan_over(_Socket("/run/dossier/validator.sock"), raw, kind)


def scan_over(connection, raw, kind):
    with closing(connection) as client:
        client.request("POST", "/validate", raw, {"Content-Type": "application/octet-stream"})
        with client.getresponse() as reply:
            mime = reply.getheader("Content-Type")
            if reply.status != 200:
                # Never consume or forward an error body from the parser.
                return validate_response(reply.status, mime, b"", kind, raw)
            # /validate returns a fixed-length buffer. A bounded read alone
            # can return just the image signature if the parser dies mid-reply.
            length = reply.getheader("Content-Length", "")
            if (reply.getheader("Transfer-Encoding") is not None
                    or not re.fullmatch(r"[1-9][0-9]{0,6}", length) or int(length) > 5 * MAX):
                raise Refusal(503, UNAVAILABLE)
            content = reply.read(int(length))
            if len(content) != int(length):
                raise Refusal(503, UNAVAILABLE)
            return validate_response(reply.status, mime, content, kind, raw)


@contextmanager
def trial_worker_tls(port, user, password, root):
    """Direct connection for the isolated trial. No DSN or remotely selectable host."""
    if (type(port) is not int or not 1 <= port <= 65535
            or not re.fullmatch(r"trial_intake_[a-f0-9]{12}", user)
            or not password or not Path(root).is_absolute() or not Path(root).is_file()
            or any(key.startswith("PG") for key in os.environ)):
        raise Refusal(503, UNAVAILABLE)
    with psycopg.connect(host="127.0.0.1", hostaddr="127.0.0.1", port=port, dbname="postgres",
                         user=user, password=password, connect_timeout=5,
                         sslmode="verify-full", sslrootcert=str(root), ssl_min_protocol_version="TLSv1.2",
                         gssencmode="disable",
                         options="-c search_path=pg_catalog -c statement_timeout=10000 -c lock_timeout=3000") as conn:
        # Check the login, its only membership and the effective transport
        # before passing any identity, file contents or statement to the worker.
        eligible = conn.execute("""
            select s.ssl and s.version in ('TLSv1.2','TLSv1.3')
              and current_user = session_user and current_database() = 'postgres'
              and r.rolcanlogin and not (r.rolsuper or r.rolinherit or r.rolbypassrls
                  or r.rolcreatedb or r.rolcreaterole or r.rolreplication)
              and not (w.rolcanlogin or w.rolsuper or w.rolinherit or w.rolbypassrls
                  or w.rolcreatedb or w.rolcreaterole or w.rolreplication)
              and not m.admin_option and not m.inherit_option and m.set_option
              and not exists (select from pg_auth_members x where x.member=w.oid
                  or (x.member=r.oid and x.roleid<>w.oid))
              and not has_schema_privilege(r.oid, 'billing', 'USAGE')
            from pg_roles r
            join pg_auth_members m on m.member=r.oid
            join pg_roles w on w.oid=m.roleid and w.rolname='billing_evidence_worker'
            cross join pg_stat_ssl s
            where r.rolname=session_user and r.rolname=%s and s.pid=pg_backend_pid()
        """, (user,)).fetchall()
        if eligible != [(True,)]:
            raise Refusal(503, UNAVAILABLE)
        yield conn


class EvidenceGateway:
    def __init__(self, rest, connect, scan=scan_private):
        endpoint = urlsplit(rest)
        if (endpoint.scheme != "http" or endpoint.hostname != "127.0.0.1" or not endpoint.port
                or rest != f"http://127.0.0.1:{endpoint.port}"):
            raise ValueError("Only the private loopback trial is supported")
        self.port = endpoint.port
        self.connect = connect
        self.scan = scan

    def _actor(self, authorization, ids):
        headers = {"Authorization": authorization, "Content-Profile": "billing_api",
                   "Content-Type": "application/json", "Accept": "application/json"}
        with closing(HTTPConnection("127.0.0.1", self.port, timeout=5)) as client:
            client.request("POST", "/rpc/evidence_authority", json.dumps(ids).encode(), headers)
            reply = client.getresponse()
            if reply.status in (401, 403):
                raise Refusal(reply.status, DENIED)
            if reply.status != 200:
                raise Refusal(503, UNAVAILABLE)
            subject = json.loads(reply.read(128) or b"null")
            if not isinstance(subject, str):
                raise Refusal(403, DENIED)
            return str(UUID(subject))

    def submit(self, authorization, body):
        try:
            if not re.fullmatch(r"Bearer [a-zA-Z0-9._-]{1,8192}", authorization or ""):
                raise Refusal(401, DENIED)
            ids, name, kind, raw = _parse(body)
            actor = self._actor(authorization, ids)
            if self.scan(raw, kind) is not True:
                raise Refusal(503, UNAVAILABLE)
            if self._actor(authorization, ids) != actor:
                raise Refusal(403, DENIED)
            # No database transaction or lock is held during the scan.
            with self.connect() as conn:
                if conn.info.host != "127.0.0.1" or conn.info.hostaddr != "127.0.0.1":
                    raise Refusal(503, UNAVAILABLE)
                conn.execute("set local role billing_evidence_worker")
                conn.execute("select set_config('request.jwt.claims',%s,true)",
                             (json.dumps({"sub": actor, "role": "authenticated"}),))
                result = conn.execute("""select billing.store_evidence(%s,%s,%s,%s,%s,%s)""",
                                      (*ids.values(), name, kind, base64.b64encode(raw).decode())).fetchone()
                if not result or str(result[0]) != ids["p_command"]:
                    raise Refusal(503, UNAVAILABLE)
            return 200, ids["p_command"]
        except Refusal as exc:
            return exc.status, {"message": str(exc)}
        except psycopg.Error as error:
            reason = error.diag.message_primary
            if reason in (INVALID, "BILLING_CASE_REQUIRED", "BILLING_COMMAND_CONFLICT"):
                return 409, {"message": reason}
            if reason == DENIED:
                return 403, {"message": DENIED}
            # A connection lost during commit is not proof of failure.
            return 503, {"message": "BILLING_EVIDENCE_UNCONFIRMED"}
        except (OSError, ValueError, HTTPException):
            return 503, {"message": UNAVAILABLE}
