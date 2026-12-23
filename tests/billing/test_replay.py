"""Replay repository SQL byte for byte in a disposable local PostgreSQL 17.

No external DSN, connection URL, credentials, application data or service endpoint
are accepted. The initial SQL contains the application's pre-migration schema.
The harness supplies platform dependencies only. Run inside the network-isolated
billing test container, as an unprivileged user, using trusted repository SQL.
"""
from datetime import date
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import shutil
import unittest

import psycopg
from psycopg import sql

from cluster import Cluster, ROOT, DDL
from recovery_inventory import inventory
from services.billing.fixture_vault import FixtureVault
import test_gateway

FIXTURES = Path(__file__).with_name("replay")


def init_auth(pg, password):
    """Use GoTrue's migrations only. No HTTP listener, user signup or mail service."""
    binary = Path(os.environ["BILLING_TEST_GOTRUE"]).resolve(strict=True)
    env = {
        "PATH": os.environ["PATH"], "GOTRUE_DB_DRIVER": "postgres",
        "GOTRUE_DB_DATABASE_URL": f"postgres://supabase_auth_admin:{password}@127.0.0.1:{pg.port}/postgres",
        "GOTRUE_DB_NAMESPACE": "auth", "API_EXTERNAL_URL": "http://127.0.0.1", "GOTRUE_SITE_URL": "http://127.0.0.1",
        "GOTRUE_JWT_SECRET": secrets.token_urlsafe(48), "GOTRUE_JWT_AUD": "authenticated",
        "GOTRUE_JWT_DEFAULT_GROUP_NAME": "authenticated", "GOTRUE_DISABLE_SIGNUP": "true",
        "GOTRUE_EXTERNAL_EMAIL_ENABLED": "false", "GOTRUE_LOG_LEVEL": "error",
    }
    # Never expose subprocess logs. Initialization errors may include a URL.
    proc = subprocess.run([binary, "migrate"], cwd=binary.parent, env=env, stdin=subprocess.DEVNULL,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30)
    if proc.returncode:
        raise RuntimeError("GoTrue migrations failed on loopback")


def platform_roles(pg):
    # Recreate platform identities independently on each loopback server.
    # No role passwords are included in the dump or shared between servers.
    password = secrets.token_urlsafe(24)
    auth_password = secrets.token_urlsafe(24)
    with pg.connect() as conn:
        if conn.info.server_version // 10000 != 17:
            raise RuntimeError("PostgreSQL 17 required")
        conn.execute(sql.SQL("create role postgres login createrole createdb bypassrls password {}")
                     .format(sql.Literal(password)))
        conn.execute(sql.SQL("create role supabase_auth_admin login password {}")
                     .format(sql.Literal(auth_password)))
        conn.execute("""
            create role anon nologin;
            create role authenticated nologin;
            create role service_role nologin bypassrls;
            grant anon, authenticated, service_role to postgres;
            alter role supabase_auth_admin set search_path=auth,public;
            grant create on database postgres to supabase_auth_admin, postgres;
            alter role postgres set search_path="$user", public, extensions;
        """)
    return password, auth_password


def operator(pg, password):
    return psycopg.connect(host="127.0.0.1", port=pg.port, user="postgres", password=password,
                           dbname="postgres", autocommit=True, connect_timeout=5,
                           options="-c statement_timeout=30000 -c lock_timeout=5000")


def bootstrap(pg):
    password, auth_password = platform_roles(pg)
    with pg.connect() as conn:
        conn.execute("""
            create schema auth authorization supabase_auth_admin;
            grant all on schema public to postgres with grant option;
            alter default privileges for role postgres in schema public
                grant select,insert,update,delete on tables to authenticated;
            alter default privileges for role postgres in schema public grant execute on functions to authenticated;
            create schema extensions authorization postgres;
            create extension pgcrypto with schema extensions;
            grant usage on schema extensions to anon,authenticated,service_role;
            create schema vault;
            create view vault.decrypted_secrets as
                select null::text as name, null::text as decrypted_secret where false;
            grant usage on schema vault to postgres;
            grant select on vault.decrypted_secrets to postgres;
        """)
    init_auth(pg, auth_password)
    with pg.connect() as conn:
        conn.execute("""
            grant usage on schema auth to postgres with grant option;
            grant execute on function auth.uid(),auth.jwt() to postgres with grant option;
            grant usage on schema auth to anon,authenticated,service_role;
            grant all on all tables in schema auth to postgres;
            grant all on all sequences in schema auth to postgres;
        """)
        if conn.execute("select exists(select from auth.users) or exists(select from auth.sessions)").fetchone()[0]:
            raise RuntimeError("Expected an empty authentication schema")
    return operator(pg, password)


def seed_legacy_test(conn, source):
    """The cleanup migration requires three exact test records. No Auth account is created."""
    ids = re.findall(r"where id = '([0-9a-f-]{36})'", source)
    values = re.findall(r"lower\(coalesce\((?:prenom|nom|email), ''\)\) = '([^']+)'", source)
    if len(ids) != 3 or len(values) != 8 or any(values[i] != "test" for i in (0, 2, 5)):
        raise RuntimeError("Historical test fixture changed")
    conn.execute("insert into public.trainers(id,prenom,nom,email) values "
                 "(%s,%s,%s,null),(%s,%s,%s,%s),(%s,%s,%s,%s)",
                 (ids[0], *values[:2], ids[1], *values[2:5], ids[2], *values[5:]))


def execute(conn, path):
    text = path.read_bytes().decode("utf-8")
    cleanup = path.name == "20260814154500_cleanup_test_trainers.sql"
    try:
        if cleanup:
            seed_legacy_test(conn, text)
        result = conn.execute(text, prepare=False)
        while result.nextset():
            pass
        empty_check = "select exists(select from public.trainers) or exists(select from auth.users)"
        if cleanup and conn.execute(empty_check).fetchone()[0]:
            raise RuntimeError("Legacy test markers remain")
        if conn.info.transaction_status != psycopg.pq.TransactionStatus.IDLE:
            raise RuntimeError(f"{path.name} left an open transaction")
    except psycopg.Error as error:
        pos = error.diag.statement_position
        location = path.name + (f":{text.count(chr(10), 0, int(pos)-1)+1}" if pos else "")
        message = f"FAIL {location} [{error.sqlstate}] {error.diag.message_primary}"
        if error.diag.message_hint:
            message += " " + error.diag.message_hint
        raise RuntimeError(message) from None


def install(conn):
    install_core(conn)
    install_billing(conn)


def install_core(conn):
    # The historic version "20260811" precedes all its longer same-day
    # versions. Sorting paths instead would break availability history.
    paths = sorted((ROOT / "supabase/migrations").glob("*.sql"), key=lambda p: p.name.split("_", 1)[0])
    versions = [path.name.split("_", 1)[0] for path in paths]
    if not paths or len(set(versions)) != len(paths) or not all(v.isdigit() for v in versions):
        raise RuntimeError("Invalid migration inventory")
    for path in paths:
        execute(conn, path)
    # These search paths are set separately on the reference platform.
    conn.execute("""
        alter function public.normalize_organization_name(text) set search_path=pg_catalog;
        alter function public.set_updated_at() set search_path=pg_catalog;
    """)
    # The notification worker reads the delivery log via an invoker RPC.
    conn.execute("grant select on public.email_logs to service_role")


def install_billing(conn):
    candidates = sorted(DDL.glob("*.sql"))
    if not candidates:
        raise RuntimeError("Missing billing candidates")
    conn.execute("set clementplane.billing_fixture='on'; set createrole_self_grant='inherit,set'")
    for path in candidates:
        execute(conn, path)
    conn.execute("reset createrole_self_grant; reset clementplane.billing_fixture")


def snapshot(source, *without_rows):
    """Single consistent snapshot of a disposable cluster, never a cleartext dump file."""
    exclusions = ["--exclude-table-data=" + table for table in without_rows]
    return subprocess.run([source.bin / "pg_dump", "-Fc", *exclusions, "postgres"],
                          env=source.env, capture_output=True, check=True, timeout=60).stdout


def restore(source, target, *, exclude_billing_data=False):
    """Keep billing DDL even when the synthetic records travel separately."""
    vault = FixtureVault(source.base / "replay.sqlite", os.urandom(32))
    try:
        exclusions = ("billing.*",) if exclude_billing_data else ()
        vault.archive("cluster", "snapshot", date.today(), snapshot(source, *exclusions))
        password, _ = restore_snapshot(target, vault.restore("cluster", "snapshot"))
        return operator(target, password)
    finally:
        vault.close()


def restore_snapshot(target, payload):
    """Load a trusted rehearsal snapshot only, with freshly generated service credentials."""
    password, auth_password = platform_roles(target)
    with target.connect() as conn:
        conn.execute("""
            create role dossier_runtime nologin noinherit;
            create role clementplane_dossier_service nologin inherit;
            grant dossier_runtime to clementplane_dossier_service;
            create role billing_writer nologin noinherit;
            create role billing_report_worker nologin noinherit;
            create role billing_pdf_worker nologin noinherit;
            create role billing_evidence_worker nologin noinherit;
            grant billing_writer, billing_report_worker, billing_pdf_worker, billing_evidence_worker to postgres;
        """)
    try:
        subprocess.run([target.bin / "pg_restore", "--exit-on-error", "--single-transaction", "-d", "postgres"],
                       env=target.env, input=payload, capture_output=True, check=True, timeout=60)
    except subprocess.CalledProcessError:
        raise RuntimeError("Could not restore the full rehearsal database") from None
    return password, auth_password


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE"), "Configurer le binaire GoTrue de recette")
class MissionReplayTest(unittest.TestCase):
    def fresh(self):
        pg = Cluster()
        self.addCleanup(pg.close)
        pg.start()
        return pg

    def check_boundaries(self, conn):
        self.assertEqual(conn.execute("""
            select count(*) from pg_class
            where relnamespace='public'::regnamespace and relkind in ('r','p') and not relrowsecurity
        """).fetchone()[0], 0)
        self.assertFalse(conn.execute("""
            select exists (
              select from (values ('anon'),('authenticated')) u(who)
              cross join (values ('public.trainer_availability'), ('public.formateurs'),
                         ('public.organisme_formateurs'), ('public.organismes')) t(tbl)
              where has_any_column_privilege(u.who,t.tbl,'SELECT')
            ) or has_schema_privilege('billing_writer','billing','CREATE') or
                   has_schema_privilege('authenticated','extensions','CREATE') or
                   has_schema_privilege('billing_writer','extensions','CREATE') or
                   has_schema_privilege('anon','billing','USAGE') or
                   has_table_privilege('service_role','billing.documents','SELECT')
        """).fetchone()[0])

    def test_assignment_invoice_and_recovery(self):
        source = self.fresh()
        baseline = FIXTURES / "initial.sql"
        rehearsal = FIXTURES / "mission_invoice.sql"
        with bootstrap(source) as conn:
            with self.assertRaisesRegex(RuntimeError, "empty local replay"):
                execute(conn, baseline)
            conn.execute("rollback")
            conn.execute("set clementplane.replay='local'")
            execute(conn, baseline)
            with self.assertRaisesRegex(RuntimeError, "empty local replay"):
                execute(conn, baseline)
            conn.execute("rollback")
            install(conn)
            self.check_boundaries(conn)
            execute(conn, rehearsal)  # includes rollback and empty-state checks
            conn.execute("set clementplane.keep_fixture='local_restore_source'")
            execute(conn, rehearsal)
            conn.execute("reset clementplane.keep_fixture")
            self.assertEqual(conn.execute("select count(*) from billing.documents").fetchone()[0], 1)
        expected = inventory(source)
        target = self.fresh()
        self.assertNotEqual(source.port, target.port)
        with restore(source, target) as conn:
            conn.execute("set clementplane.replay='local'")
            self.check_boundaries(conn)
            execute(conn, FIXTURES / "verify_restored.sql")
        self.assertTrue(expected == inventory(target), "Rehearsal data changed during recovery")
        check_api(self, target)


def check_api(case, db):
    # Reuse the local HTTP harness without registering inherited unittest cases.
    class Recovered(test_gateway.GatewayTest):
        pass

    g = Recovered
    g.pg=db
    g.secret=secrets.token_urlsafe(48)
    password=secrets.token_urlsafe(32)
    with db.connect() as conn:
        [(g.entity,g.owner),(g.secondary,g.other)]=conn.execute("""
            select e.id::text, m.user_id::text from billing.entities e
            join billing.memberships m on m.entity_id=e.id order by e.siren""").fetchall()
        conn.execute(sql.SQL("create role billing_test_gateway login noinherit password {}").format(sql.Literal(password)))
        conn.execute("grant anon, authenticated to billing_test_gateway")
    case.addCleanup(g.doClassCleanups)
    g.start_gateway(os.environ.get("BILLING_TEST_POSTGREST") or shutil.which("postgrest"),
                    password, include_public=True)
    query={"p_entity":g.entity}
    status,missions=g.call("rpc/mission_options_for_invoice",g.owner,query)
    case.assertEqual(status,200)
    case.assertEqual(sorted((m['origin'],m['price'],m['billing_state']) for m in missions),
                     [('organization',280,'final'),('personal',120,'final')])
    case.assertNotIn("PRIVATE_FIXTURE_ONLY",str(missions))
    case.assertEqual(g.call("rpc/mission_options_for_invoice",g.other,query),(200,[]))
    case.assertEqual(g.call("rpc/series_preview",g.owner,query)[1]['next_number'],'QA-0002')
    case.assertEqual(g.call("rpc/series_preview",g.other,{"p_entity":g.secondary})[1]['next_number'],'QA-0001')
    [invoice]=g.call("invoice_list",g.owner)[1]
    case.assertEqual(invoice['number'],'QA-0001')
    doc={**query,'p_document':invoice['id']}
    original=g.call("rpc/document",g.owner,doc)[1]["snapshot"]
    case.assertEqual(original['amounts']['gross'],480)
    case.assertEqual({m['id'] for m in original['missions']},{m['mission_id'] for m in missions})
    case.assertEqual(g.call("rpc/document",g.other,doc),(200,None))
    case.assertEqual(g.call("invoice_list",g.other),(200,[]))
    if os.environ.get("BILLING_TEST_REPLAY_BROWSER") == "1":
        site=db.base/"site"
        env=dict(os.environ,VITE_BILLING_DIRECTORY_MODE="recorded",VITE_BILLING_FIXTURE="true",
                 VITE_SUPABASE_URL="http://127.0.0.1:55321",VITE_SUPABASE_ANON_KEY="billing-fixture",
                 VITE_DOSSIER_ENABLED="false",VITE_GOOGLE_CALENDAR_ENABLED="false",VITE_MICROSOFT_CALENDAR_ENABLED="false")
        subprocess.run(["node","node_modules/vite/bin/vite.js","build","--configLoader","native",
                        "--outDir",str(site),"--logLevel","error"],cwd=ROOT,env=env,check=True,timeout=140)
        env=dict(os.environ,SITE=str(site),GATEWAY=g.base,
                 ACTORS=json.dumps([{'id':i,'token':test_gateway.fixture_session(g.secret,i,'aal1')} for i in [g.owner,g.other]]))
        subprocess.run(["node", str(FIXTURES / "restored_browser.mjs")], cwd=ROOT, check=True, env=env, timeout=100)
    with db.connect() as conn:
        case.assertEqual(conn.execute("""select (select count(*) from billing.documents),
            (select count(*) from public.email_logs),(select count(*) from billing.dispatches),
            (select count(*) from public.mission_response_outbox where status='pending' and attempts=0)""").fetchone(),(1,0,0,1))
