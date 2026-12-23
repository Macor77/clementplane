"""Acceptance of the installed pilot API, isolated from the simulation API."""
from pathlib import Path
import sys
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb
from private_site import PrivateSite, run

DDL = Path(__file__).resolve().parents[2] / "supabase/operations/pilot"


def ensure(condition, reason):
    if not condition:
        raise RuntimeError(reason)


class Handler(PrivateSite):
    def allowed(self):
        if self.path.startswith("/rest/v1/"):
            if self.headers.get("Accept-Profile", "public") != "public" or self.headers.get(
                    "Content-Profile", "public") != "public":
                return False
            if self.path in {"/rest/v1/rpc/trainer_billing_access", "/rest/v1/rpc/trainer_billing"}:
                return self.command == "POST" and self.headers.get_content_type() == "application/json"
        return super().allowed()


def install(conn):
    parts = ["000_lines.sql", "001_workspace.sql", "002_sources.sql"]
    for path in parts:
        conn.execute((DDL / path).read_text())


def access(conn):
    return conn.execute("select * from public.trainer_billing_access()").fetchall()


def api(conn, action, payload):
    return conn.execute("select public.trainer_billing(%s,%s)", (action, Jsonb(payload))).fetchone()[0]


def refused(conn, action, payload):
    try:
        with conn.transaction():
            api(conn, action, payload)
    except psycopg.errors.RaiseException as exc:
        ensure(str(exc.diag.message_primary).startswith("BILLING_"), "Unexpected rejection")
        return
    except psycopg.errors.InsufficientPrivilege:
        return
    raise RuntimeError("Unexpected permission for " + action)


def prepare(pg):
    with pg.connect() as conn:
        install(conn)
        ensure(conn.execute("select enabled from trainer_billing.pilot_control").fetchall() == [(False,)],
               "Pilot must be closed at installation")
        ensure(not conn.execute("select from trainer_billing.pilot_seats").fetchall(), "Unexpected enrollment")
        ensure(not conn.execute("""select from pg_class where relnamespace='trainer_billing'::regnamespace
                and relkind='r' and not relrowsecurity""").fetchall(), "Missing row security")
        ensure(not conn.execute("""select from pg_proc where pronamespace='public'::regnamespace
            and proname in ('trainer_billing','trainer_billing_access')
            and (prosecdef or has_function_privilege('anon',oid,'execute')
                 or has_function_privilege('service_role',oid,'execute'))""").fetchall(), "Public API privileges")
        ensure(not conn.execute("""select from pg_class where relnamespace='trainer_billing'::regnamespace
              and relkind='r' and has_table_privilege('authenticated',oid,'select,insert,update,delete')
              """).fetchall(), "Direct client privileges")
        for slot, name in enumerate(("alex", "sam"), 1):
            user, trainer = conn.execute("""select u.id,t.id from auth.users u join public.trainers t
                on t.user_id=u.id where u.email=%s""", (name+"-test@example.invalid",)).fetchone()
            entity, = conn.execute("""insert into trainer_billing.entities(siren,legal_name,address)
                values(%s,%s,'Avenue du test') returning id""", (f"{slot:09}", "Entreprise fictive "+str(slot))).fetchone()
            conn.execute("insert into trainer_billing.pilot_seats(slot,user_id,trainer_id) values (%s,%s,%s)",
                         (slot, user, trainer))
            conn.execute("insert into trainer_billing.memberships values (%s,%s,'owner')", (entity, user))
        conn.execute("update trainer_billing.pilot_control set enabled=true")
    with pg.connect(role="authenticated", user=user) as conn:
        ensure(not access(conn), "Inactive seat")
    with pg.connect() as conn:
        conn.execute("update trainer_billing.pilot_seats set enabled=true")
    print("PASS pilote · installation fermée, aucune inscription implicite, droits directs refusés", flush=True)


def exercise(backend, browser):
    pg = backend._pg
    with pg.connect() as conn:
        first, second = conn.execute("""select s.user_id,m.entity_id from trainer_billing.pilot_seats s
            join trainer_billing.memberships m using(user_id) order by slot""").fetchall()
    user, entity = first
    args = {"p_entity": str(entity)}
    with pg.connect(role="authenticated", user=user, aal="aal1") as conn:
        ensure(len(access(conn)) == 1, "First owner missing")
        ensure(api(conn, "workspace", args)["missions"], "Missing pilot missions")
        for name in ("issue", "issue_simulation", "store_evidence", "prepare_delivery", "set_fixture_bank"):
            refused(conn, name, args)
        settings = {**args, "p_kind": "settings", "p_document": None, "p_command": str(uuid4()),
                    "p_data": {"id": str(entity), "revision": 0, "name": "Entreprise fictive 1",
                               "siren": "000000001", "address": "Avenue du test", "terms": "30 jours", "days": 30}}
        refused(conn, "record_action", settings)
    with pg.connect(role="authenticated", user=user) as conn:
        saved = api(conn, "record_action", settings)
        ensure(saved == api(conn, "record_action", settings), "Settings replay")
        ensure(api(conn, "workspace", args)["settings"]["terms_days"] == 30, "Default terms not saved")
    print("PASS pilote · missions de l'émetteur, paramètres après double facteur, aucune émission", flush=True)
    browser("drafts")
    with pg.connect() as conn:
        [(doc, customer, revision)] = conn.execute("""select id,customer_id,revision from trainer_billing.documents
            where discarded_at is null""").fetchall()
        ensure(revision == 1 and customer, "One draft with customer required")
        ensure(conn.execute("select count(*) from trainer_billing.customers").fetchone() == (1,), "Extra customer")
    query = {**args, "p_document": str(doc)}
    with pg.connect(role="authenticated", user=second[0], aal="aal1") as conn:
        ensure(len(access(conn)) == 1, "Second owner missing")
        refused(conn, "workspace", args)
        refused(conn, "document", query)
        refused(conn, "discard_draft", {**query, "p_command": str(uuid4()), "p_revision": 1})
        own = api(conn, "workspace", {"p_entity": str(second[1])})
        ensure(not own["customers"] and not own["documents"], "Cross-owner disclosure")
    with pg.connect() as conn:
        conn.execute("update trainer_billing.pilot_seats set enabled=false where slot=1")
    with pg.connect(role="authenticated", user=user) as conn:
        ensure(not access(conn), "Seat still authorized")
        refused(conn, "workspace", args)
    browser("blocked")
    with pg.connect() as conn:
        conn.execute("update trainer_billing.pilot_seats set enabled=true where slot=1")
        conn.execute("update trainer_billing.pilot_control set enabled=false")
    for account, issuer in (first, second):
        with pg.connect(role="authenticated", user=account) as conn:
            ensure(not access(conn), "Global stop failed")
            refused(conn, "workspace", {"p_entity": str(issuer)})
    with pg.connect() as conn:
        conn.execute("update trainer_billing.pilot_control set enabled=true")
    browser("retained")
    with pg.connect(role="authenticated", user=user, aal="aal1") as conn:
        original = api(conn, "document", query)
        ensure(original["revision"] == 1 and original["customer_id"] == str(customer), "Lost draft")
        edit = {**query, "p_customer": str(customer), "p_original": None, "p_content": original["content"],
                "p_kind": "invoice", "p_revision": 1, "p_command": str(uuid4())}
        result = api(conn, "save_draft", edit)
        ensure(result["revision"] == 2 and result == api(conn, "save_draft", edit), "Duplicate write")
        refused(conn, "save_draft", {**edit, "p_command": str(uuid4())})
        refused(conn, "save_draft", {**edit, "p_revision": 2})
    print("PASS pilote · clients et brouillons cloisonnés, suspension et reprise, doublons et conflits refusés")


if __name__ == "__main__":
    run(durable=sys.modules[__name__])
