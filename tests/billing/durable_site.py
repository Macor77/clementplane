"""Acceptance of the installed pilot API, isolated from the simulation API."""
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlsplit
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb
from private_site import PrivateSite, run
from phone_backend import _request
from durable_issuance import check as verify_issuance
from durable_continuity import check as verify_continuity
from durable_series import check as verify_series
from durable_archive import check as verify_archive

from supabase.operations.pilot.package import package


def ensure(condition, reason):
    if not condition:
        raise RuntimeError(reason)


class Handler(PrivateSite):
    def do_POST(self):
        if self.path != "/functions/v1/billing-finalize":
            return super().do_POST()
        origin = self.server.origin
        length = self.headers.get("Content-Length", "")
        auth = self.headers.get("Authorization", "")
        if (self.headers.get_all("Origin") != [origin] or self.headers.get_all("Host") != [urlsplit(origin).netloc]
                or self.headers.get("Transfer-Encoding") or self.headers.get_content_type() != "application/json"
                or not auth.startswith("Bearer ") or self.headers.get_all("Authorization") != [auth]
                or not length.isdecimal() or not 1 <= int(length) <= 256):
            return self.send(403)
        backend = self.server.backend
        with subprocess.Popen(["node", str(Path(__file__).with_name("durable_render.mjs"))],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as proc:
            def write(data):
                proc.stdin.write(json.dumps(data) + "\n")
                proc.stdin.flush()

            try:
                write(dict(origin=origin, body=self.rfile.read(int(length)).decode(), authorization=auth))
                event = json.loads(proc.stdout.readline())
                if event.get("rpc") == "trainer_billing_issue":
                    ensure(event["data"]["p_action"] == "render", "Unexpected rendering request")
                    data = _request(backend.rest, "/rpc/trainer_billing_issue", data=event["data"], token=auth[7:])
                    write(data)
                    event = json.loads(proc.stdout.readline())
                    if event.get("rpc") == "trainer_billing_finalize":
                        args = event["data"]
                        ensure(args["p_account"] == data["account_id"] and args["p_ticket"] == data["ticket"],
                               "Renderer changed ticket or identity")
                        with backend._pg.connect(role="service_role") as conn:
                            final, = conn.execute("select public.trainer_billing_finalize(%s,%s,%s)",
                                (args["p_ticket"], args["p_account"], args["p_pdf"])).fetchone()
                        write(final)
                        event = json.loads(proc.stdout.readline())
                proc.stdin.close()
                ensure(proc.wait(timeout=10) == 0, "Renderer failed")
                return self.send(event["status"], json.dumps(event["result"]).encode())
            finally:
                if proc.poll() is None:
                    proc.kill()

    def allowed(self):
        if self.path.startswith("/rest/v1/"):
            if self.headers.get("Accept-Profile", "public") != "public" or self.headers.get(
                    "Content-Profile", "public") != "public":
                return False
            if self.path in {"/rest/v1/rpc/trainer_billing_access", "/rest/v1/rpc/trainer_billing",
                             "/rest/v1/rpc/trainer_billing_enrollment", "/rest/v1/rpc/trainer_billing_series",
                             "/rest/v1/rpc/trainer_billing_organization", "/rest/v1/rpc/trainer_billing_issue",
                             "/rest/v1/rpc/trainer_billing_followup"}:
                return self.command == "POST" and self.headers.get_content_type() == "application/json"
        return super().allowed()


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
        # Use the managed installer's role. Nothing in this installation
        # should need new permissions on the existing authentication schema.
        conn.autocommit = True
        conn.execute("set role postgres")
        sql = package()
        conn.execute(sql)
        try:
            conn.execute(sql)
        except psycopg.errors.RaiseException as exc:
            conn.execute("rollback")
            ensure(exc.diag.message_primary == "PILOT_INSTALLATION_CONFLICT", "Unexpected installation failure")
        else:
            raise RuntimeError("Reinstallation was allowed")
        conn.autocommit = False
        print("PASS pilote · installation unique sous rôle postgres · SHA-256 " + sha256(sql.encode()).hexdigest())
        ensure(not conn.execute("select rolsuper from pg_roles where rolname=current_user").fetchone()[0],
               "Privileged installer")
        ensure(conn.execute("select enabled from trainer_billing.pilot_control").fetchall() == [(False,)],
               "Pilot must be closed at installation")
        ensure(not conn.execute("select from trainer_billing.pilot_seats").fetchall(), "Unexpected enrollment")
        ensure(not conn.execute("""select from pg_proc where pronamespace='trainer_billing'::regnamespace
                and proname in ('stage_owner','seat_access','offer_setup','approve_setup','organization_view','same_company')
                and (prosecdef or has_function_privilege('authenticated',oid,'execute')
                    or has_function_privilege('trainer_billing_writer',oid,'execute'))""").fetchall(),
               "Unexpected operator grants")
        ensure(not conn.execute("""select from pg_class where relnamespace='trainer_billing'::regnamespace
                and relkind='r' and not relrowsecurity""").fetchall(), "Missing row security")
        ensure(not conn.execute("""select from pg_proc where pronamespace='public'::regnamespace
            and proname in ('trainer_billing','trainer_billing_access','trainer_billing_enrollment',
                             'trainer_billing_series','trainer_billing_organization','trainer_billing_issue','trainer_billing_followup')
            and (prosecdef or has_function_privilege('anon',oid,'execute')
                 or has_function_privilege('service_role',oid,'execute'))""").fetchall(), "Public API privileges")
        ensure(not conn.execute("""select from pg_class where relnamespace='trainer_billing'::regnamespace
              and relkind='r' and has_table_privilege('authenticated',oid,'select,insert,update,delete')
              """).fetchall(), "Direct client privileges")
        (user, trainer), (other, profile) = conn.execute("""select u.id,t.id from auth.users u
            join public.trainers t on t.user_id=u.id where u.email in
            ('alex-test@example.invalid','sam-test@example.invalid') order by u.email""").fetchall()
        identity = (1, user, trainer)
        offer = "select trainer_billing.offer_setup(%s,%s,%s)"
        stage = "select trainer_billing.stage_owner(%s,%s,%s,%s,%s,'Avenue du test')"
        reject(conn, offer, (1, user, profile), "PILOT_IDENTITY_REQUIRED")
        conn.execute(offer, identity)
        conn.execute(offer, identity)
        reject(conn, offer, (1, other, profile), "PILOT_EXISTING_ALLOCATION")
        reject(conn, stage, (1, user, trainer, '000000018', 'Reserved'), "PILOT_EXISTING_ALLOCATION")
        params = (2, other, profile, '000000026', 'Entreprise fictive 2')
        entity, = conn.execute(stage, params).fetchone()
        ensure(conn.execute(stage, params).fetchone() == (entity,), "Duplicate admission")
    with pg.connect(role="authenticated", user=user) as conn:
        ensure(not access(conn) and enrollment(conn) is None, "Premature invitation")
    with pg.connect(role="postgres") as conn:
        conn.execute("update trainer_billing.pilot_control set enabled=true")
    with pg.connect(role="authenticated", user=other) as conn:
        ensure(not access(conn) and enrollment(conn) is None, "Inactive seat")
        ensure(enrollment(conn, "submit", {}) is None, "Other identity can apply")
    with pg.connect(role="postgres") as conn:
        conn.execute("select trainer_billing.seat_access(2,%s,%s,true)", (other, entity))
    print("PASS pilote · installation fermée, aucune inscription implicite, droits directs refusés", flush=True)


def reject(conn, sql, params, reason):
    try:
        with conn.transaction():
            conn.execute(sql, params)
    except psycopg.errors.RaiseException as exc:
        ensure(exc.diag.message_primary == reason, "Unexpected rejection")
    else:
        raise RuntimeError("Missing rejection " + reason)


SETUP = "select public.trainer_billing_enrollment(%s,%s)"


def enrollment(conn, action="status", data=None):
    return conn.execute(SETUP, (action, Jsonb(data or {}))).fetchone()[0]


def onboarding(pg, browser):
    approve = "select trainer_billing.approve_setup(%s,%s,%s,%s)"
    review = "select revision from trainer_billing.setup_requests where slot=1"
    with pg.connect(role="postgres") as conn:
        user, trainer = conn.execute("select user_id,trainer_id from trainer_billing.setup_requests").fetchone()
        second, = conn.execute("select id from trainer_billing.entities").fetchone()
    identity = (1, user, trainer)
    actor = {"account_id": str(user), "trainer_id": str(trainer)}
    with pg.connect(role="authenticated", user=user, aal="aal1") as conn:
        ensure(enrollment(conn) == dict(actor, state="invited"), "Invitation missing")
        claim = dict(actor, siren="000000026", legal_name="Entreprise déclarée", address="Adresse fictive")
        for patch in ({"siren": "000000000"}, {"siren": "000000019"}, {"legal_name": " "},
                      {"account_id": str(uuid4())}, {"trainer_id": str(uuid4())}, {"role": "owner"}):
            reject(conn, SETUP, ("submit", Jsonb({**claim, **patch})), "BILLING_INVALID_SETUP")
        pending = enrollment(conn, "submit", claim)
        ensure(pending == dict(claim, state="pending") and not access(conn), "Duplicate issuer leak")
        refused(conn, "workspace", {"p_entity": str(second)})
    with pg.connect(role="postgres") as conn:
        old, = conn.execute(review).fetchone()
        reject(conn, approve, (*identity, old), "PILOT_EXISTING_ALLOCATION")
        ensure(conn.execute(review).fetchone() == (old,), "Lost request on conflict")
    with pg.connect(role="authenticated", user=user) as conn:
        corrected = enrollment(conn, "submit", dict(claim, siren="000 000 034"))
        ensure(corrected["siren"] == "000000034", "Correction failed")
    with pg.connect(role="postgres") as conn:
        reject(conn, approve, (*identity, old), "PILOT_SETUP_CHANGED")
        conn.execute("delete from trainer_billing.setup_requests where slot=1 and user_id=%s and trainer_id=%s",
                     (user, trainer))
    with pg.connect(role="authenticated", user=user) as conn:
        ensure(enrollment(conn, "submit", claim) is None and not access(conn), "Revoked invitation")
    with pg.connect(role="postgres") as conn:
        conn.execute("select trainer_billing.offer_setup(%s,%s,%s)", identity)
    browser("enroll")
    with pg.connect(role="authenticated", user=user) as conn:
        ensure(not access(conn) and enrollment(conn) == dict(actor, state="pending", siren="000000018",
               legal_name="Entreprise fictive 1", address="Avenue du test"), "Missing declaration")
    with pg.connect(role="postgres") as conn:
        revision, = conn.execute(review).fetchone()
        entity, = conn.execute(approve, (*identity, revision)).fetchone()
        reject(conn, approve, (*identity, revision), "PILOT_SETUP_CHANGED")
        reject(conn, "select trainer_billing.seat_access(1,%s,%s,true)", (user, second), "PILOT_SEAT_MISMATCH")
    with pg.connect(role="authenticated", user=user) as conn:
        ensure(enrollment(conn) is None and not access(conn), "Approval activated a seat")
    with pg.connect(role="postgres") as conn:
        conn.execute("select trainer_billing.seat_access(1,%s,%s,true)", (user, entity))
    print("PASS pilote · demande personnelle, révision, doublon, retrait et activation distincte", flush=True)


def settlement_history(pg, first, second):
    company, document = verify_archive(pg)
    owner, entity = first
    ensure(company == entity, "Archive owner mismatch")
    statement = """insert into trainer_billing.settlements
        (entity_id,document_id,id,recorded_by,received_on,method,amount,reverses)
        values(%s,%s,%s,%s,%s,'transfer',%s,%s)"""
    with pg.connect(role="postgres") as conn:
        recorded, = conn.execute("select issued_on from trainer_billing.issued_records").fetchone()
        def payment(amount, reverse=None, actor=owner):
            return (entity, document, uuid4(), actor, recorded, amount, reverse)
        first_receipt = payment(100)
        conn.execute(statement, first_receipt)
        reject(conn, statement, payment(573), "BILLING_INVALID_SETTLEMENT")
        reject(conn, statement, payment(100, actor=second[0]), "BILLING_INVALID_SETTLEMENT")
        reject(conn, statement, payment(99, first_receipt[2]), "BILLING_INVALID_SETTLEMENT")
        reversal = payment(100, first_receipt[2])
        conn.execute(statement, reversal)
        reject(conn, statement, payment(100, first_receipt[2]), "BILLING_INVALID_SETTLEMENT")
        reject(conn, statement, payment(100, reversal[2]), "BILLING_INVALID_SETTLEMENT")
        conn.execute(statement, payment(200))
        reject(conn, "update trainer_billing.settlements set amount=1", (), "BILLING_SETTLEMENT_LOCKED")
        reject(conn, "delete from trainer_billing.settlements", (), "BILLING_SETTLEMENT_LOCKED")
        reject(conn, "truncate trainer_billing.settlements", (), "BILLING_SETTLEMENT_LOCKED")
    with pg.connect(role="authenticated", user=owner, aal="aal1") as conn:
        result = api(conn, "workspace", {"p_entity": str(entity)})
        invoice, = result["issued"]
        ensure(invoice["id"] == str(document) and invoice["number"] == "FA-10000"
               and invoice["customer"] == "Atelier fictif du canal"
               and (invoice["gross"], invoice["paid"], invoice["remaining"]) == (672, 200, 472)
               and len(result["documents"]) == 1, "Invalid ledger")
    with pg.connect(role="authenticated", user=second[0], aal="aal1") as conn:
        ensure(not api(conn, "workspace", {"p_entity": str(second[1])})["issued"], "Cross-issuer history")
    print("PASS pilote · règlement partiel et contrepassation, historique conservé, excédent refusé")
    return invoice


def organization(pg, browser, first, second, doc, invoice):
    user, entity = first
    other, issuer = second
    link = "select trainer_billing.organization_view(%s,%s,%s,true)"
    with pg.connect() as conn:
        org, = conn.execute("""insert into public.organizations(id,name,slug,siren)
            values(gen_random_uuid(),'Atelier double profil','atelier-double','000000018') returning id""").fetchone()
        conn.execute("""insert into public.organization_members(organization_id,user_id,role,status)
             values (%s,%s,'owner','active')""", (org, user))

    def view(account, details=True):
        with pg.connect(role="authenticated", user=account, aal="aal1") as conn:
            return conn.execute("select public.trainer_billing_organization(%s,%s)", (org, details)).fetchone()[0]

    ensure(view(user) is None, "OF membership implicitly authorized")
    with pg.connect(role="postgres") as conn:
        reject(conn, link, (other, issuer, org), "PILOT_COMPANY_MISMATCH")
        reject(conn, link, (user, issuer, org), "PILOT_COMPANY_MISMATCH")
        conn.execute(link, (user, entity, org))
    ensure(view(other) is None and view(user, False)["drafts"] is None, "Company panel overexposed")
    visible = view(user)
    ensure(visible["entity_id"] == str(entity) and [r["id"] for r in visible["drafts"]] == [str(doc)],
           "Company panel points to a different ledger")
    ensure(visible["issued"] == [invoice] and view(user, False)["issued"] is None, "OF ledger mismatch")
    browser("company")
    with pg.connect() as conn:
        conn.execute("update public.organizations set siren='000000026' where id=%s", (org,))
    ensure(view(user) is None, "Company mismatch ignored")
    with pg.connect() as conn:
        conn.execute("update public.organizations set siren='000000018' where id=%s", (org,))
        conn.execute("select trainer_billing.seat_access(1,%s,%s,false)", (user, entity))
    ensure(view(user) is None, "OF view after suspension")
    with pg.connect(role="postgres") as conn:
        conn.execute("select trainer_billing.seat_access(1,%s,%s,true)", (user, entity))
        conn.execute("select trainer_billing.organization_view(%s,%s,%s,false)", (user, entity, org))
    ensure(view(user) is None, "Revoked OF link")
    with pg.connect(role="postgres") as conn:
        conn.execute(link, (user, entity, org))
    ensure(view(user) == visible, "Reopening created another ledger")
    print("PASS pilote · double profil, émetteur unique, droit personnel, refus si SIREN différent ou accès retiré")


def exercise(backend, browser):
    pg = backend._pg
    onboarding(pg, browser)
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
                               "siren": "000000018", "address": "Avenue du test", "terms": "30 jours", "days": 30}}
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
    with pg.connect(role="postgres") as conn:
        conn.execute("update trainer_billing.memberships set permission='reader' where user_id=%s", (user,))
    with pg.connect(role="authenticated", user=user) as conn:
        ensure(api(conn, "document", query)["revision"] == 1, "Read permission lost")
        refused(conn, "discard_draft", {**query, "p_command": str(uuid4()), "p_revision": 1})
    with pg.connect(role="postgres") as conn:
        conn.execute("update trainer_billing.memberships set permission='owner' where user_id=%s", (user,))
    with pg.connect(role="postgres") as conn:
        conn.execute("select trainer_billing.seat_access(1,%s,%s,false)", (user, entity))
    with pg.connect(role="authenticated", user=user) as conn:
        ensure(not access(conn), "Seat still authorized")
        refused(conn, "workspace", args)
    browser("blocked")
    with pg.connect(role="postgres") as conn:
        conn.execute("select trainer_billing.seat_access(1,%s,%s,true)", (user, entity))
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
        mission = api(conn, "mission_options_for_invoice", args)[0]
        link = {"origin": mission["origin"], "id": mission["mission_id"], "allocation": "final", "line_number": 1}
        linked = {**edit, "p_command": str(uuid4()), "p_revision": 0, "p_document": str(uuid4()),
                  "p_content": {**original["content"], "missions": [link]}}
        api(conn, "save_draft", linked)
        query_link = {**args, "p_origin": link["origin"], "p_mission": link["id"]}
        ensure(api(conn, "draft_for_mission", query_link) == linked["p_document"], "Missing reservation")
        refused(conn, "save_draft", {**linked, "p_command": str(uuid4()), "p_document": str(uuid4())})
        api(conn, "discard_draft", {**args, "p_document": linked["p_document"],
                                   "p_command": str(uuid4()), "p_revision": 1})
        ensure(api(conn, "draft_for_mission", query_link) is None, "Stale reservation")
    with pg.connect() as conn:
        conn.execute("update auth.users set banned_until=now()+interval '1 day' where id=%s", (user,))
    with pg.connect(role="authenticated", user=user) as conn:
        ensure(not access(conn), "Old token authorized despite account suspension")
        refused(conn, "workspace", args)
    with pg.connect() as conn:
        conn.execute("update auth.users set banned_until=null where id=%s", (user,))
    verify_series(pg)
    invoice = settlement_history(pg, first, second)
    organization(pg, browser, first, second, doc, invoice)
    verify_issuance(pg, browser)
    verify_continuity(pg)
    print("PASS pilote · une seule réservation par mission, libération après retrait du brouillon")
    print("PASS pilote · clients et brouillons cloisonnés, suspension et reprise, doublons et conflits refusés")


if __name__ == "__main__":
    run(durable=sys.modules[__name__])
