"""One-use synthetic recovery, from a disposable local lab to a *blank* rehearsal.

No caller-supplied dump, credentials, DSN or production data. Contains a pair
of disposable password hashes. Keep the image and logins private and separate.
"""
import asyncio
from dataclasses import dataclass
import json
import re

from preview_install import migration, once, reviewed_hooks, REVALIDATION
from recovery_inventory import inventory, _inventory_query, SCHEMAS
from clean_start import EMAIL_DELIVERY_SEED
from phone_backend import start
from restore_files import populate

EFFECTS = ("audit_membership", "audit_series", "reserve_draft_missions",
           "queue_issued_pdf", "report_issued", "report_receipt")


@dataclass(frozen=True, repr=False)
class Rehearsal:
    sql: str
    accounts: tuple
    files: dict
    comparison: str
    rows: int


def _inserts(pg, options, count, auth=False):
    dump = pg.tool("pg_dump", "--data-only", "--column-inserts", "--no-owner",
                   "--no-comments", *options, "postgres")
    lines = [line for line in dump.splitlines() if line.startswith("INSERT INTO ")]
    if len(lines) != count or any(not line.endswith(";") for line in lines):
        raise RuntimeError("Unexpected rows in synthetic rehearsal")
    if auth:
        if any(not line.startswith(("INSERT INTO auth.users ", "INSERT INTO auth.identities "))
               or line.count("@") != line.count("@example.invalid") for line in lines):
            raise RuntimeError("Unexpected identity")
    elif "@" in dump:
        raise RuntimeError("Unexpected contact")
    if re.search(r"https?://|Bearer |private.key|\$cp_|eyJ[A-Za-z0-9._-]{70,}", dump, re.I):
        raise RuntimeError("Unexpected content")
    return "\n".join(line.replace("INSERT INTO public.", "INSERT INTO cp_rehearsal.", 1) for line in lines)


def _records(pg):
    with pg.connect() as conn:
        conn.execute("update billing.pilot_control set enabled=false")
        conn.execute("""update public.mission_formateurs set proposal_token=null,proposal_expires_at=null
                     where proposal_token is not null or proposal_expires_at is not null""")
        if not conn.execute("""
            select (select count(*) from auth.users)=3 and (select count(*) from auth.identities)=2
              and (select count(*) from auth.users where email in
                  ('alex-test@example.invalid','sam-test@example.invalid') and email_confirmed_at is not null)=2
              and not exists(select from auth.users where phone is not null or coalesce(recovery_token,'')<>''
                   or coalesce(confirmation_token,'')<>'' or (email is null and encrypted_password is not null))
              and not exists(select from auth.sessions) and not exists(select from auth.mfa_factors)
              and not exists(select from public.email_logs) and not exists(select from billing.dispatches)
              and not exists(select from billing.pdf_jobs)
        """).fetchone()[0]:
            raise RuntimeError("Expected offline accounts with no sessions or outgoing actions")
        checks = _inventory_query(conn).as_string(conn).replace('"public".', '"cp_rehearsal".')
    expected = inventory(pg)
    size = sum(count for count, _ in expected.values())
    if len(expected) != 95 or not 50 <= size <= 100:
        raise RuntimeError("Review schema or sample size")
    # Keep logical names stable even though the target uses its private schema.
    result = json.dumps({s + "." + t: [n, digest] for (s, t), (n, digest) in expected.items()},
                        separators=(",", ":"), sort_keys=True)
    compare = f"""(select jsonb_object_agg(namespace||'.'||relation,jsonb_build_array(rows,digest))
                        from ({checks}) i) is distinct from '{result}'::jsonb"""
    people = _inserts(pg, ["--table=auth.users", "--table=auth.identities"], 5, auth=True)
    app = _inserts(pg, ["--schema=" + s for s in SCHEMAS], size)
    return people + "\n" + app, compare, size


def _defer_hooks(body):
    # No trigger is disabled on any existing object. Define side effects only
    # after their original records are present, in the same transaction.
    touched = []
    def defer(match):
        touched.append(match.group())
        return ""

    body = re.sub(r"^CREATE TRIGGER [^\n]+;$", defer, body, flags=re.M)
    if sorted(touched) != reviewed_hooks(REVALIDATION.is_file()):
        raise RuntimeError("Review application hooks")
    for effect in EFFECTS:
        body, count = re.subn(r"^create trigger " + effect + r" [^;]+;", defer, body, flags=re.M)
        if count != 1:
            raise RuntimeError("Review billing hooks")
    # The source contains the exact IDs and timestamps for all twelve labels.
    body, count = re.subn(r'^insert into cp_rehearsal\."(?:competency_catalog|equipment_catalog|'
                          r'support_request_categories)" [^\n]+;$', "", body, flags=re.M)
    if count != 12:
        raise RuntimeError("Review reference rows")
    # Restore the original controls and their timestamps from the
    # snapshot, never insert a second set of defaults over recovered records.
    if body.count(EMAIL_DELIVERY_SEED) != 1:
        raise RuntimeError("Review email delivery reference rows")
    body = body.replace(EMAIL_DELIVERY_SEED, "")
    return body, "\n".join(touched)


def rehearsal():
    from scan_lab import ScannerLab
    from services.billing.scanner_health import probe
    from services.dossier import scanner

    body, hooks = _defer_hooks(migration())
    with ScannerLab() as av, start() as lab:
        if av.official and asyncio.run(probe(av.folder / "db", scanner.clamd)).code:
            raise RuntimeError("Official scanner not ready for rehearsal")
        files = populate(lab, av)
        accounts = tuple(lab.accounts)
        inserts, comparison, rows = _records(lab._pg)
    # The original preflight (including empty Auth and schema checks) stays
    # intact. Only the expected *post*-installation fixture contents differ.
    body = once(body, "\n$cp_package$;", "\n" + inserts + "\n" + hooks + "\n$cp_package$;")
    start_mark = "     -- BEGIN EXPECTED EMPTY RECORDS"
    end_mark = "     -- END EXPECTED EMPTY RECORDS"
    head, rest = body.split(start_mark)
    _, tail = rest.split(end_mark)
    if not head.endswith("     or pg_has_role(current_user,'billing_writer','set')\n"):
        raise RuntimeError("Review post-installation conditions")
    verify = """
     or (select count(*) from auth.users)<>3 or (select count(*) from auth.identities)<>2
     or exists(select from auth.sessions) or exists(select from auth.mfa_factors)
     or (select count(*) from billing.pilot_control where not enabled)<>1
     or exists(select from cp_rehearsal.email_logs) or exists(select from billing.pdf_jobs)
     or (select count(*) from billing.documents where status='issued')<>2
     or (select count(*) from billing.evidence)<>1 or (select count(*) from billing.pdf_copies)<>1
     or exists(select from pg_trigger where not tgisinternal and tgenabled<>'O'
         and tgrelid in (select oid from pg_class where relnamespace='billing'::regnamespace))"""
    body = head + verify + tail
    body = once(body, "end $cp_install$;", f"""set local datestyle='ISO, YMD';
  set local bytea_output='hex';
  if {comparison} then raise exception 'Rehearsal inventory mismatch'; end if;
end $cp_install$;""")
    return Rehearsal(body, accounts, files, comparison, rows)
