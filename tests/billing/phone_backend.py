"""Loopback-only phone rehearsal using real disposable Auth and PostgREST.

No hosted project, external API key, production configuration or caller DSN.
The operator owns the two ephemeral accounts and supplies the HTTP front end.
"""
from collections import Counter
from contextlib import ExitStack, contextmanager
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import time
from urllib.parse import urlsplit

from psycopg import sql

from cluster import Cluster, ROOT
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from test_replay import bootstrap, execute
from clean_start import install_on_blank


def _port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _request(url, path, *, data=None, token=None, schema=None):
    """Local only. Do not follow redirects, inherit proxies or display bodies on errors."""
    host = urlsplit(url)
    if host.hostname != "127.0.0.1" or host.scheme != "http" or not host.port:
        raise ValueError("Local API required")
    conn = HTTPConnection("127.0.0.1", host.port, timeout=5)
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if schema:
        headers["Content-Profile" if data is not None else "Accept-Profile"] = schema
    try:
        conn.request("GET" if data is None else "POST", path,
                     None if data is None else json.dumps(data).encode(), headers)
        response = conn.getresponse()
        payload = response.read()
        if response.status == 503:
            raise ConnectionError("Local API not ready")
        if response.status // 100 != 2:
            raise RuntimeError(f"Local {path.split('?')[0]} returned HTTP {response.status}")
        return json.loads(payload) if payload else None
    finally:
        conn.close()


def _stop(proc):
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)


def _launch(stack, binary, env, cwd):
    proc = subprocess.Popen([binary], cwd=cwd, env={"PATH": os.environ["PATH"], **env},
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    stack.callback(_stop, proc)
    return proc


def _ready(proc, probe):
    for _ in range(120):
        if proc.poll() is not None:
            raise RuntimeError("Local rehearsal service exited")
        try:
            return probe()
        except (OSError, HTTPException):
            time.sleep(.1)
    raise RuntimeError("Local rehearsal service did not start")


def _auth(stack, pg, password, jwt, *, signup):
    port = _port()
    url = f"http://127.0.0.1:{port}"
    binary = Path(os.environ["BILLING_TEST_GOTRUE"]).resolve(strict=True)
    env = {
        "GOTRUE_DB_DRIVER": "postgres",
        "GOTRUE_DB_DATABASE_URL": f"postgres://supabase_auth_admin:{password}@127.0.0.1:{pg.port}/postgres",
        "GOTRUE_DB_NAMESPACE": "auth", "GOTRUE_API_HOST": "127.0.0.1",
        "GOTRUE_API_PORT": str(port), "API_EXTERNAL_URL": url, "GOTRUE_SITE_URL": url,
        "GOTRUE_JWT_SECRET": jwt, "GOTRUE_JWT_AUD": "authenticated",
        "GOTRUE_JWT_DEFAULT_GROUP_NAME": "authenticated",
        "GOTRUE_EXTERNAL_EMAIL_ENABLED": "true", "GOTRUE_MAILER_AUTOCONFIRM": "true",
        "GOTRUE_DISABLE_SIGNUP": "false" if signup else "true",
        "GOTRUE_MFA_TOTP_ENROLL_ENABLED": "true", "GOTRUE_MFA_TOTP_VERIFY_ENABLED": "true",
        "GOTRUE_MFA_MAX_ENROLLED_FACTORS": "5",
        "GOTRUE_LOG_LEVEL": "error",
    }
    proc = _launch(stack, binary, env, binary.parent)
    _ready(proc, lambda: _request(url, "/health"))
    return url


def _service_roles(pg, auth_password=None):
    """Provision the local API role and use an existing Auth login after recovery."""
    rest_password = secrets.token_urlsafe(32)
    with pg.connect() as admin:
        if auth_password is None:
            auth_password = secrets.token_urlsafe(32)
            admin.execute(sql.SQL("alter role supabase_auth_admin password {}").format(sql.Literal(auth_password)))
        admin.execute(sql.SQL("create role billing_phone_api login noinherit password {}").format(sql.Literal(rest_password)))
        admin.execute("grant anon, authenticated to billing_phone_api")
    return auth_password, rest_password


def _register(url, account, name):
    """Register a disposable trainer, then close the enrollment session."""
    info = {"first_name": name, "last_name": "Exemple", "trainer_navigation_tour_v1": True,
            "signup_intent": "trainer", "terms_accepted": True, "terms_version": "2026-11-18",
            "privacy_acknowledged": True, "privacy_version": "2026-11-18"}
    response = _request(url, "/signup", data={**account, "data": info})
    if not response.get("access_token") or response["user"]["email"] != account["email"]:
        raise RuntimeError("Expected an auto-confirmed synthetic user")
    _request(url, "/logout", data={}, token=response["access_token"])
    return response["user"]["id"]


def _rest(stack, pg, password, jwt, session, *, expected_numbers=("QA-0001",)):
    port = _port()
    url = f"http://127.0.0.1:{port}"
    binary = Path(os.environ["BILLING_TEST_POSTGREST"]).resolve(strict=True)
    env = {
        "PGRST_DB_URI": f"postgres://billing_phone_api:{password}@127.0.0.1:{pg.port}/postgres",
        "PGRST_DB_SCHEMAS": "public,billing_api", "PGRST_DB_ANON_ROLE": "anon",
        "PGRST_DB_PRE_REQUEST": "billing_api.private_response", "PGRST_JWT_SECRET": jwt,
        "PGRST_SERVER_HOST": "127.0.0.1", "PGRST_SERVER_PORT": str(port),
        "PGRST_DB_CHANNEL_ENABLED": "false", "PGRST_LOG_LEVEL": "error",
    }
    proc = _launch(stack, binary, env, pg.base)
    rows = _ready(proc, lambda: _request(url, "/invoice_list?select=number", token=session, schema="billing_api"))
    if Counter(row["number"] for row in rows) != Counter(expected_numbers):
        raise RuntimeError("Unexpected rehearsal invoices")
    return url


class Backend:
    def __init__(self, resources, pg, auth, rest, accounts, owner):
        self._resources = resources
        self._pg = pg
        self.auth = auth
        self.rest = rest
        self.accounts = accounts
        self._owner = owner
        self._closed = False
        resources.callback(self._discard)

    def _discard(self):
        self._closed = True
        self.accounts.clear()

    def can_enroll(self, token):
        """Check the session with Auth itself. Neither decoded claims nor user input suffice."""
        if self._closed:
            return False
        try:
            user = _request(self.auth, "/user", token=token)
        except (RuntimeError, ValueError, OSError, HTTPException):
            return False
        return user.get("id") == self._owner and user.get("email") == self.accounts[0]["email"]

    def seat(self, enabled):
        """Operator only. Change the first test user's access, never the second."""
        if type(enabled) is not bool:
            raise ValueError("Boolean required")
        if self._closed:
            raise RuntimeError("Phone rehearsal closed")
        with self._pg.connect() as conn:
            changed = conn.execute("""update billing.pilot_seats set enabled=%s
                where slot=1 and user_id=(select id from auth.users where email='alex-test@example.invalid')""",
                (enabled,))
            if changed.rowcount != 1:
                raise RuntimeError("First rehearsal seat missing")

    def close(self):
        self._resources.close()


@contextmanager
def start(*, before_rest=None):
    """Run isolated processes until the operator exits the context."""
    with ExitStack() as stack:
        pg = Cluster()
        stack.callback(pg.close)
        pg.start()
        jwt = secrets.token_urlsafe(48)
        accounts = [{"email": f"{name}-test@example.invalid", "password": secrets.token_urlsafe(18)}
                    for name in ("alex", "sam")]
        with bootstrap(pg) as conn:
            conn.execute("set clementplane.replay='local'")
            install_on_blank(pg, conn)
            auth_password, rest_password = _service_roles(pg)
            # Permit signup solely during private initialization, before handing out either URL.
            with ExitStack() as signup:
                url = _auth(signup, pg, auth_password, jwt, signup=True)
                for account, name in zip(accounts, ("Alex", "Sam")):
                    _register(url, account, name)
            conn.execute("set clementplane.keep_fixture='local_restore_source'; set clementplane.phone_users='local_gotrue'")
            execute(conn, Path(__file__).with_name("replay") / "mission_invoice.sql")
            conn.execute("reset clementplane.phone_users; reset clementplane.keep_fixture")
            if conn.execute("update billing.pilot_seats set enabled=false where slot=2").rowcount != 1:
                raise RuntimeError("Second test seat missing")
        if before_rest is not None:
            before_rest(pg)
        auth = _auth(stack, pg, auth_password, jwt, signup=False)
        response = _request(auth, "/token?grant_type=password", data=accounts[0])
        session, owner = response["access_token"], response["user"]["id"]
        rest = _rest(stack, pg, rest_password, jwt, session)
        _request(auth, "/logout", data={}, token=session)
        yield Backend(stack, pg, auth, rest, accounts, owner)
