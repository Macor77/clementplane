"""Assemble the operator-reviewed SQL only. Never connect or apply automatically."""
from hashlib import sha256
from pathlib import Path
import re
import sys

FILES = ("000_lines.sql", "001_workspace.sql", "002_sources.sql", "003_admission.sql", "004_onboarding.sql",
         "005_series.sql", "006_organization.sql", "007_archive.sql", "008_settlements.sql",
         "009_ubl.sql", "010_issue.sql", "011_followup.sql", "012_review.sql", "013_registry.sql", "014_self_series.sql")
ROOT = Path(__file__).resolve().parent


def package(*, review_only=False):
    if sorted(path.name for path in ROOT.glob("*.sql")) != list(FILES):
        raise ValueError("Unexpected installation inventory")
    fragments = []
    for name in (FILES[-3:] if review_only else FILES):
        text = (ROOT / name).read_text(encoding="utf-8")
        if re.search(r"(?im)^\s*(commit|rollback|begin)\s*;|clementplane\.billing_fixture|"
                     r"\b(billing_api|cp_rehearsal)\.|\bgrant\b[^;]+\bon\s+(?:schema\s+)?auth\b|"
                     r"https?://|@(?:outlook|gmail)\.", text):
            raise ValueError("Unexpected operation in " + name)
        fragments.append("-- " + name + "\n" + text)
    base = """begin;
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog,public;
select pg_advisory_xact_lock(1946517362, 1);
""" + "\n".join(fragments)
    if review_only:
        return base + "\nnotify pgrst,'reload schema';\ncommit;\n"
    return base + """
do $assertions$
begin
  if (select count(*) from trainer_billing.pilot_control where not enabled)<>1
     or exists (select from trainer_billing.pilot_seats)
     or exists (select from trainer_billing.issued_records)
     or exists (select from trainer_billing.settlements)
     or exists (select from trainer_billing.live_issuers)
     or exists (select from trainer_billing.issue_tickets)
     or exists (select from trainer_billing.credit_links)
     or exists (select from trainer_billing.handoffs)
     or exists (select from trainer_billing.followup_commands)
     or (select count(*) from pg_proc where pronamespace='public'::regnamespace
                and proname in ('trainer_billing_issue','trainer_billing_followup'))<>2
     or not exists (select from pg_proc where pronamespace='public'::regnamespace
                and proname='trainer_billing_finalize' and not has_function_privilege('anon',oid,'execute')
                and not has_function_privilege('authenticated',oid,'execute')
                and has_function_privilege('service_role',oid,'execute'))
     or exists (select from trainer_billing.series_plans)
     or exists (select from trainer_billing.organization_views)
     or exists (select from trainer_billing.setup_requests)
     or exists (select from trainer_billing.entities)
     or exists (select from trainer_billing.documents)
     or exists (select from pg_class where relnamespace='trainer_billing'::regnamespace
                and relkind='r' and (not relrowsecurity or
                has_table_privilege('authenticated',oid,'select,insert,update,delete')
                or has_table_privilege('anon',oid,'select,insert,update,delete')))
     or exists (select from pg_proc where pronamespace='public'::regnamespace
                and proname in ('trainer_billing','trainer_billing_access','trainer_billing_enrollment',
                             'trainer_billing_series','trainer_billing_organization',
                             'trainer_billing_issue','trainer_billing_followup')
                and (prosecdef or has_function_privilege('anon',oid,'execute')
                    or has_function_privilege('service_role',oid,'execute')
                    or not has_function_privilege('authenticated',oid,'execute')))
     or exists (select from pg_roles where rolname='trainer_billing_writer' and
                (rolcanlogin or rolbypassrls or rolsuper or rolcreaterole or rolcreatedb or rolinherit))
  then raise exception 'PILOT_INSTALLATION_NOT_CLOSED'; end if;
end $assertions$;
notify pgrst,'reload schema';
commit;
"""


if __name__ == "__main__":
    import argparse
    options = argparse.ArgumentParser()
    options.add_argument("--review-only", action="store_true", help="Upgrade the existing pilot only")
    data = package(review_only=options.parse_args().review_only).encode("utf-8")
    print("SHA-256 " + sha256(data).hexdigest(), file=sys.stderr)
    sys.stdout.buffer.write(data)
