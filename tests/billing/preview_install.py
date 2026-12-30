"""Build one standalone Supabase SQL file for a disposable rehearsal.

Only the repository builder runs here, on loopback. Never link the generated
directory to a production project or copy its file into supabase/migrations.
"""
import argparse
from pathlib import Path
import re

from psycopg import sql

from clean_start import build, LOOKUPS, EMAIL_DELIVERY_SEED
from cluster import DDL, ROOT
from test_replay import FIXTURES

INITIAL = ROOT / "supabase/migrations/20260716180000_create_missions.sql"
REVALIDATION = INITIAL.with_name("20261222073500_close_obsolete_revalidations.sql")
REVALIDATION_TRIGGER = ("CREATE TRIGGER guard_mission_revalidation BEFORE DELETE OR UPDATE OF statut "
                        "ON cp_rehearsal.mission_formateurs FOR EACH ROW EXECUTE FUNCTION "
                        "cp_rehearsal.guard_mission_revalidation();")
FILENAME = "qa_isolated_installation.sql"
MARKER = "-- INSERT REVIEWED DDL HERE"
# Resolve hosted Auth references as the installer, retaining invoker permissions.
BRIDGE = """
set local search_path=pg_catalog,public,extensions;
set local check_function_bodies=on;
set local row_security=on;
create function cp_rehearsal.uid() returns uuid language sql stable security invoker
    set search_path='' return auth.uid();
create function cp_rehearsal.jwt() returns jsonb language sql stable security invoker
    set search_path='' return auth.jwt();
revoke all on function cp_rehearsal.uid(),cp_rehearsal.jwt() from public,anon,authenticated,service_role;
grant execute on function cp_rehearsal.uid(),cp_rehearsal.jwt() to authenticated;
"""


def private(text):
    return text.replace("public.", "cp_rehearsal.").replace(
        "SET search_path TO 'public'", "SET search_path TO 'cp_rehearsal'")


def once(text, fragment, replacement):
    if text.count(fragment) != 1:
        raise ValueError("Review change to rehearsal template")
    return text.replace(fragment, replacement)


def billing():
    paths = sorted(DDL.glob("*.sql"))
    if len(paths) != 43 or paths[-1].name != "051_evidence_scanner.sql":
        raise ValueError("Review billing migration set")
    parts = ["set local clementplane.billing_fixture='on';"]
    for path in paths:
        body = private(path.read_text(encoding="utf-8"))
        if re.findall(r"^(begin|commit|rollback);[ \t]*$", body, re.M | re.I) != ["begin", "commit"]:
            raise ValueError("Unexpected transaction in " + path.name)
        body = re.sub(r"^(?:begin|commit);[ \t]*$", "", body, flags=re.M)
        if path.name.startswith("001_"):
            body = once(body, "create role billing_writer nologin",
                        "set local createrole_self_grant='inherit,set';\ncreate role billing_writer nologin")
            body = once(body, "create schema billing;", "set local createrole_self_grant='';\ncreate schema billing;")
            body = once(body, "grant usage on schema auth, public to billing_writer;",
                        "grant usage on schema cp_rehearsal to billing_writer;")
        if path.name.startswith("014_"):
            body = once(body, "create schema if not exists extensions;", "")
            body = once(body, "create extension if not exists pgcrypto with schema extensions;", "")
            body = once(body, "grant usage on schema extensions to billing_writer;", """
do $$ begin
  if not has_schema_privilege('billing_writer','extensions','USAGE') then
    grant usage on schema extensions to billing_writer;
  end if;
end $$;""")
        body = re.sub(r"\bauth\.(uid|jwt)\(\)", r"cp_rehearsal.\1()", body)
        parts.append("-- " + path.name + "\n" + body)
    parts.append("revoke billing_writer from current_user;\nset local clementplane.billing_fixture='off';")
    return "\n".join(parts)


def reviewed_hooks(with_revalidation):
    # Keep both the billing branch and its integration with the mission fix reproducible.
    hooks = (FIXTURES / "preview_triggers.txt").read_text(encoding="utf-8").splitlines()
    if len(set(hooks)) != 30 or len(hooks) != 30 or sum(" ON auth.users " in h for h in hooks) != 2:
        raise ValueError("Review base trigger manifest")
    if with_revalidation:
        hooks.append(REVALIDATION_TRIGGER)
    return sorted(hooks)


def migration():
    if INITIAL.read_bytes():
        raise ValueError("Review initial migration")
    ddl, hooks, labels = build()
    parts = [re.sub(r"^SET default_", "SET LOCAL default_", private(ddl), flags=re.M), BRIDGE]
    parts.extend(private(hook) + ";" for hook in hooks)
    for table, (_, columns) in LOOKUPS.items():
        # psycopg 3.1 requires a live connection for Identifier. The builder
        # has already closed. Only fixed catalog names are allowed here.
        if not all(re.fullmatch(r"[a-z][a-z_]*", name) for name in (table, *columns)):
            raise ValueError("Review catalog identifiers")
        names = ",".join(f'"{name}"' for name in columns)
        for row in labels[table]:
            values = ",".join(sql.Literal(value).as_string(None) for value in row)
            parts.append(f'insert into cp_rehearsal."{table}" ({names}) values ({values});')
    parts.append(EMAIL_DELIVERY_SEED)
    parts.append(billing())
    parts.append((FIXTURES / "preview_policies.sql").read_text(encoding="utf-8"))
    package = "\n".join(parts)
    if re.search(r"\$cp_(?:install|package)\$|\bpublic\.|on schema auth,|https?://|net[.]http|"
                 r"pg_net|cron[.]|secret_key|eyJ[A-Za-z0-9._-]{70,}", package, re.I):
        raise ValueError("Review private DDL before packaging")
    expected = reviewed_hooks(REVALIDATION.is_file())
    if sorted(re.findall(r"^CREATE TRIGGER [^\n]+;$", package, flags=re.M)) != expected:
        raise ValueError("Review application hooks")
    # Verify actual installed definitions, not only the number of triggers.
    definitions = ", ".join(sql.Literal(h[:-1]).as_string(None) for h in expected)
    guard = once((FIXTURES / "preview_guard.sql").read_text(encoding="utf-8"),
                 "/* REVIEWED TRIGGER DEFINITIONS */", definitions)
    return once(guard, MARKER, package)


def prepare(folder):
    folder = folder.resolve()
    if folder == ROOT or ROOT in folder.parents or any((p / ".git").exists() for p in folder.parents):
        raise ValueError("Use a new private directory outside the checkout")
    if folder.exists():
        raise FileExistsError(folder)
    body = migration()
    folder.mkdir(mode=0o700)
    (folder / FILENAME).write_text(body, encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prepare", type=Path, required=True)
    prepare(parser.parse_args().prepare)
