"""Consolidate repository migrations on a disposable builder for a blank target.

The destination already has its own Auth schema, extensions and platform roles.
Never export them, stamp a migration as applied, or replay legacy business-data
updates there. No connection string, external dump or SQL input is supported.
"""
from contextlib import contextmanager
import re

from psycopg import sql

from cluster import Cluster, ROOT
import test_replay as replay

SCHEMAS = ("activity_private", "calendar_private", "dossier",
           "microsoft_calendar_private", "notification_private", "public")
LOOKUPS = {
    "competency_catalog": (2, ("name", "normalized_name", "is_active")),
    "equipment_catalog": (4, ("name", "normalized_name", "is_active")),
    "support_request_categories": (6, ("key", "label", "sort_order", "is_active")),
}
# A namespace-filtered dump does not include triggers attached to auth.users.
TRIGGERS = ("on_auth_user_created", "trg_record_signup_legal_acceptances")


@contextmanager
def fresh():
    pg = Cluster()
    try:
        pg.start()
        with replay.bootstrap(pg) as conn:
            conn.execute("set clementplane.replay='local'")
            yield pg, conn
    finally:
        pg.close()


# Legacy projects in this rehearsal grant access to new public objects by
# default. Other targets do not. Keep the destination's policy for future DDL.
LEGACY = {("r", name) for name in ("INSERT", "DELETE", "UPDATE", "SELECT")} | {("f", "EXECUTE")}


def defaults(conn):
    records = conn.execute("""
        select defaclobjtype, privilege_type,
            defaclnamespace='public'::regnamespace and not is_grantable
            and grantee='authenticated'::regrole as expected
        from pg_default_acl d cross join lateral aclexplode(d.defaclacl)
        where defaclrole='postgres'::regrole and defaclnamespace in (0,'public'::regnamespace)
    """).fetchall()
    if not records:
        return "closed"
    if all(ok for _, _, ok in records) and {(obj, priv) for obj, priv, _ in records} == LEGACY:
        return "legacy"
    raise RuntimeError("Blank local application requires known defaults")


def guard(conn):
    ok = conn.execute("""
        select current_user='postgres' and session_user=current_user
         and current_setting('clementplane.replay',true)='local'
         and inet_client_addr()=inet '127.0.0.1' and inet_server_addr()=inet '127.0.0.1'
         and current_setting('server_version_num')::int/10000=17
         and exists(select from pg_roles where rolname='fixture_owner' and rolsuper)
         and exists(select from pg_roles where rolname=current_user and not rolsuper)
         and not exists(select from pg_extension where extname in ('pg_cron','pg_net','http'))
         and not exists(select from auth.users) and not exists(select from auth.sessions)
         and not exists(select from pg_namespace where nspname=any(%s))
         and not exists(select from pg_class where relnamespace='public'::regnamespace)
         and not exists(select from pg_proc where pronamespace='public'::regnamespace)
         and not exists(select from pg_type where typnamespace='public'::regnamespace)
         and not exists(select from pg_trigger where tgrelid='auth.users'::regclass
                            and tgname=any(%s))
         and not exists(select from pg_roles where rolname in
             ('dossier_runtime','clementplane_dossier_service','billing_writer',
              'billing_report_worker','billing_pdf_worker','billing_evidence_worker'))
         and has_table_privilege('auth.users','trigger')
         and has_table_privilege('auth.users','references')
    """, ([*SCHEMAS[:-1], "billing", "billing_api"], list(TRIGGERS))).fetchone()[0]
    if ok is not True:
        raise RuntimeError("Blank local application and platform prerequisites required")
    defaults(conn)
    if conn.execute("select to_regclass('supabase_migrations.schema_migrations') is not null").fetchone()[0]:
        rows = conn.execute("select version from supabase_migrations.schema_migrations limit 2").fetchall()
        initial = ROOT / "supabase/migrations/20260716180000_create_missions.sql"
        if rows and (rows != [("20260716180000",)] or initial.read_bytes().strip()):
            raise RuntimeError("Unexpected migration history")


def dump_ddl(pg):
    # Only a pg_dump executed here, on a server created inside fresh(). This is
    # SQL for libpq, not psql. Its random CLI directives are not SQL statements.
    text = pg.tool("pg_dump", "--schema-only", "--no-owner", "--no-comments",
                   *(f"--schema={name}" for name in SCHEMAS), "postgres")
    directives = re.findall(r"^\\.*$", text, flags=re.M)
    if directives:
        if (len(directives) != 2 or not re.fullmatch(r"\\restrict [a-zA-Z0-9]+", directives[0])
                or directives[1] != directives[0].replace("restrict ", "unrestrict ")):
            raise RuntimeError("Unexpected client directive in local dump")
        text = re.sub(r"^\\.*$", "", text, flags=re.M)
    # The platform owns the public namespace. Leave its existing grants alone.
    for statement in ("CREATE SCHEMA public;", "GRANT ALL ON SCHEMA public TO postgres WITH GRANT OPTION;"):
        if text.splitlines().count(statement) != 1:
            raise RuntimeError("Unexpected public namespace in local dump")
        text = text.replace("\n"+statement+"\n", "\n")
    if re.search(r"^(?:BEGIN|COMMIT|ROLLBACK|START TRANSACTION);", text, flags=re.M|re.I):
        raise RuntimeError("Unexpected transaction directive")
    # Handle object creation defaults separately. No implicit grant may be
    # introduced into a target which started with restricted defaults.
    text = re.sub(r"^-- Name: DEFAULT PRIVILEGES FOR (?:FUNCTIONS|TABLES); Type: DEFAULT ACL; Schema: public;[^\n]*\n"
                  r"--\n\nALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT [A-Z, ]+ TO authenticated;\n\n\n--\n",
                  "", text, flags=re.M)
    if re.search(r"^ALTER DEFAULT PRIVILEGES", text, flags=re.M):
        raise RuntimeError("Review new creation grants in builder")
    # Keep statement and lock deadlines and confine dump settings to this transaction.
    text, separator, statements = text.partition('-- Name: ')
    if not separator:
        raise RuntimeError("Missing schema definitions")
    text = re.sub(r"^SET (?:statement|lock|idle_in_transaction_session|transaction)_timeout = 0;$", "", text, flags=re.M)
    text = text.replace("SELECT pg_catalog.set_config('search_path', '', false);",
                        "SELECT pg_catalog.set_config('search_path', '', true);")
    return re.sub(r"^SET ([a-z_]+) = ", r"SET LOCAL \1 = ", text, flags=re.M) + separator + statements


def triggers(conn):
    with conn.transaction():
        conn.execute("set local search_path=''")
        rows = conn.execute("""
            select tgname,pg_get_triggerdef(t.oid),t.tgenabled from pg_trigger t
            join pg_proc f on f.oid=t.tgfoid
            where t.tgrelid='auth.users'::regclass and not t.tgisinternal
              and f.pronamespace='public'::regnamespace order by tgname
        """).fetchall()
    if tuple(name for name, _, enabled in rows if enabled == "O") != TRIGGERS or len(rows) != 2:
        raise RuntimeError("Unexpected signup triggers")
    return [definition for _, definition, _ in rows]


def catalog(conn):
    found = {}
    for table, (count, columns) in LOOKUPS.items():
        stmt = sql.SQL("select {} from public.{} order by 1").format(
            sql.SQL(",").join(map(sql.Identifier, columns)), sql.Identifier(table))
        rows = conn.execute(stmt).fetchall()
        if len(rows) != count or not all(row[-1] for row in rows):
            raise RuntimeError("Check lookup migrations")
        found[table] = rows
    return found


def build():
    with fresh() as (source, conn):
        guard(conn)
        replay.execute(conn, replay.FIXTURES / "initial.sql")
        replay.install_core(conn)
        schemas = conn.execute("""
            select nspname from pg_namespace where nspname !~ '^pg_' and
            nspname not in ('information_schema','vault','extensions','auth') order by 1
        """).fetchall()
        if tuple(r[0] for r in schemas) != SCHEMAS:
            raise RuntimeError("Review new application namespaces")
        # No implicit transfer of organizations, profiles, placeholder identities
        # or any other records inserted by the prehistory.
        return dump_ddl(source), triggers(conn), catalog(conn)


def _apply(conn, baseline):
    ddl, hooks, labels = baseline
    with conn.transaction():
        guard(conn)
        profile = defaults(conn)
        conn.execute("""
            -- Restoring on top of the legacy defaults would regrant access
            -- to functions/tables whose privileges were explicitly removed.
            alter default privileges for role postgres in schema public
                revoke select,insert,update,delete on tables from authenticated;
            alter default privileges for role postgres in schema public
                revoke execute on functions from authenticated;
            create role dossier_runtime nologin noinherit;
            create role clementplane_dossier_service nologin inherit;
            grant dossier_runtime to clementplane_dossier_service;
        """)
        result = conn.execute(ddl, prepare=False)
        while result.nextset():
            pass
        for hook in hooks:
            conn.execute(hook)
        for table, (_, columns) in LOOKUPS.items():
            insert = sql.SQL("insert into public.{} ({}) values ({})").format(
                sql.Identifier(table), sql.SQL(",").join(map(sql.Identifier, columns)),
                sql.SQL(",").join(sql.Placeholder() for _ in columns))
            with conn.cursor() as cur:
                cur.executemany(insert, labels[table])
        if profile == "legacy":
            conn.execute("""
                alter default privileges for role postgres in schema public
                    grant select,insert,update,delete on tables to authenticated;
                alter default privileges for role postgres in schema public
                    grant execute on functions to authenticated;
            """)
        if defaults(conn) != profile or catalog(conn) != labels or triggers(conn) != hooks:
            raise RuntimeError("Catalog or trigger drift")
        if conn.execute("""
              select exists(select from public.organizations) or exists(select from public.profiles)
                or exists(select from public.trainers) or exists(select from auth.users)
                or has_table_privilege('authenticated','public.feature_announcements','insert')
                or has_function_privilege('authenticated','public.calendar_claim()','execute')
                or exists(select from pg_class where relnamespace='public'::regnamespace
                          and relkind in ('r','p') and not relrowsecurity)
        """).fetchone()[0]:
            raise RuntimeError("Application is not empty or permissions are incomplete")


def install_on_blank(pg, conn):
    """Stop before opening Auth or API if even one DDL or grant differs."""
    guard(conn)
    baseline = build()
    _apply(conn, baseline)
    if dump_ddl(pg) != baseline[0]:
        raise RuntimeError("Restored application differs from its clean builder")
    replay.install_billing(conn)
