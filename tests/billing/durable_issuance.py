"""Exercise the browser, isolated finalizer and durable ledger on one local fixture."""
from base64 import b64decode, b64encode
from datetime import timedelta
from hashlib import sha256
import json
from uuid import uuid4
from xml.etree import ElementTree

from psycopg import errors
from psycopg.types.json import Jsonb

from cluster import Cluster
from validate_xml import validate


_DATA = "select public.trainer_billing(%s,%s)"
_ISSUE = "select public.trainer_billing_issue(%s,%s)"
_FINAL = "select public.trainer_billing_finalize(%s,%s,%s)"
_FOLLOW = "select public.trainer_billing_followup(%s,%s)"


def _require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def _call(conn, sql, action, payload):
    return conn.execute(sql, (action, Jsonb(payload))).fetchone()[0]


def _reject(conn, sql, params, reason):
    try:
        with conn.transaction():
            conn.execute(sql, params)
    except (errors.RaiseException, errors.InsufficientPrivilege) as exc:
        if exc.diag.message_primary != reason:
            raise
    else:
        raise RuntimeError("Missing pilot rejection " + reason)


def _configure(pg, owner, issuer, today):
    """Keep the original draft and its customer. Use a new customer for the finalizer."""
    identity = {"p_entity": str(issuer)}
    settings = dict(id=str(issuer), revision=1, name="Entreprise fictive 1", siren="000000018",
                    address="1 avenue du Test, 75001 Paris", vat_number="FR66000000018",
                    routing_address="000000018", regime="standard", tax_basis="cash", french_services=True,
                    terms="À 30 jours", days=30, reform_group="sme_micro",
                    recovery_notice="Indemnité forfaitaire pour frais de recouvrement de 40 €.",
                    penalty_notice="Pénalités de retard au taux de trois fois le taux d’intérêt légal.",
                    discount_notice="Aucun escompte pour paiement anticipé.",
                    print_identity={"status": "ei", "civil_name": "Alex Exemple",
                                    "siret": "00000001800010", "ape": "85.59A"})
    buyer = dict(id=str(uuid4()), revision=0, name="Pratique facturation",
                 address="2 rue de la Recette, 75002 Paris", email="recette@example.invalid", country="FR",
                 category="business", siren="000000034", vat_number="FR17000000034",
                 routing_address="000000034", fiscal_verified=True)
    content = dict(reference="REC-1", buyer_revision=1, service_framework="ordinary", special_validation=False,
                   notes="Recette sur données fictives", missions=[], deposits=[], due_auto=True,
                   due_date=(today + timedelta(days=30)).isoformat(), service_date=today.isoformat(),
                   lines=[dict(label="Pratique facturation", unit="jour", quantity="1", unit_price="100",
                               discount_pct="0", regime="standard", vat_rate="20", nature="service",
                               service_dates=[today.isoformat()])])
    target = dict(identity, p_document=str(uuid4()))
    draft = dict(target, p_customer=buyer["id"], p_original=None, p_revision=0, p_kind="invoice",
                 p_content=content, p_command=str(uuid4()))
    with pg.connect(role="authenticated", user=owner, aal="aal2") as conn:
        for kind, row in (("settings", settings), ("customer", buyer)):
            _call(conn, _DATA, "record_action", dict(identity, p_document=None, p_kind=kind,
                                                    p_command=str(uuid4()), p_data=row))
        _call(conn, _DATA, "save_draft", draft)
    return target, draft


def _preflight(pg, owner, other, issuer, target, draft):
    initial = dict(target, p_revision=1)
    with pg.connect(role="authenticated", user=owner, aal="aal1") as conn:
        _reject(conn, _ISSUE, ("review", Jsonb(initial)), "BILLING_ISSUE_DISABLED")
    with pg.connect(role="postgres") as conn:
        _require(conn.execute("""select has_function_privilege('service_role',oid,'execute')
            and not has_function_privilege('authenticated',oid,'execute')
            and not has_function_privilege('anon',oid,'execute')
            from pg_proc where pronamespace='public'::regnamespace and proname='trainer_billing_finalize'
            """).fetchall() == [(True,)], "Unexpected finalizer privileges")
        _require(conn.execute("""select trainer_billing.issuer_identifiers('000000018','FR66000000018'),
            trainer_billing.issuer_identifiers('000000034',''),trainer_billing.issuer_identifiers('000000035',''),
            trainer_billing.issuer_identifiers('000000034','FR66000000018')""").fetchone()
            == (True, True, False, False), "Identifier check")
        conn.execute("insert into trainer_billing.live_issuers(entity_id) values (%s)", (issuer,))
    with pg.connect(role="authenticated", user=owner, aal="aal1") as conn:
        proposal = _call(conn, _ISSUE, "review", initial)
        ticket = proposal["ticket"]
        _require(proposal["snapshot"]["number"] == "FA-10001", "Wrong first live number")
    # Test the date boundary in the pure preparation step. It must not issue
    # a document or change the server clock.
    with pg.connect(role="postgres") as conn:
        _reject(conn, """select trainer_billing.check_manual_delivery(
                 trainer_billing.invoice_payload(q,s.trainer_id,date '2027-09-01'),date '2027-09-01')
             from trainer_billing.issue_tickets q join trainer_billing.pilot_seats s on s.user_id=q.account_id
             where q.ticket=%s""", (ticket,), "BILLING_PLATFORM_REQUIRED")
    with pg.connect(role="authenticated", user=other) as conn:
        _reject(conn, _ISSUE, ("review", Jsonb(initial)), "BILLING_ACCESS_DENIED")
        _reject(conn, _ISSUE, ("render", Jsonb({"p_ticket": ticket})), "BILLING_ACCESS_DENIED")
    with pg.connect(role="service_role") as conn:
        invalid = b64encode(b"invalid").decode()
        _reject(conn, _FINAL, (ticket, other, invalid), "BILLING_ACCESS_DENIED")
        _reject(conn, _FINAL, (ticket, owner, invalid), "BILLING_INVALID_PDF")
    with pg.connect(role="authenticated", user=owner) as conn:
        edited = dict(draft, p_command=str(uuid4()), p_revision=1,
                      p_content=dict(draft["p_content"], reference="REC-2"))
        _call(conn, _DATA, "save_draft", edited)
        _reject(conn, _ISSUE, ("review", Jsonb(initial)), "BILLING_REVISION_CONFLICT")
        _reject(conn, _ISSUE, ("render", Jsonb({"p_ticket": ticket})), "BILLING_REVISION_CONFLICT")
    with pg.connect(role="service_role") as conn:
        _reject(conn, _FINAL, (ticket, owner, invalid), "BILLING_REVISION_CONFLICT")
    with pg.connect() as conn:
        _require(conn.execute("select count(*) from trainer_billing.issued_records").fetchone() == (1,),
                 "A review or rejected confirmation consumed a number")
    print("PASS pilote · activation individuelle, isolation du rendu, PDF invalide et révision périmée refusés")


def _originals(conn, identity, number, kind, archived):
    """Retrieve through a trainer session, compare to the immutable bytes and their digests."""
    for fmt in ("pdf", "ubl"):
        result = _call(conn, _FOLLOW, "download", dict(identity, p_format=fmt))
        data = b64decode("".join(result["content"].split()), validate=True)
        _require(result["number"] == number and data == archived[fmt] and
                 result["sha256"] == sha256(data).hexdigest(), "Downloaded original changed")
    pdf, ubl = archived["pdf"], archived["ubl"]
    _require(pdf.startswith(b"%PDF-") and pdf.rstrip().endswith(b"%%EOF"), "Missing finalizer PDF")
    root = ElementTree.fromstring(ubl)
    expected = "Invoice" if kind == "invoice" else "CreditNote"
    _require(root.tag.endswith("}" + expected) and root.findtext("{*}ID") == number, "Wrong archived XML")
    if kind == "credit":
        _require(root.findtext("{*}BillingReference/{*}InvoiceDocumentReference/{*}ID") == "FA-10001",
                 "Credit note without the original reference")
    return number, ubl.decode()


def _replay(pg, owner, issuer, doc, number, pdf):
    with pg.connect() as conn:
        (ticket,), = conn.execute("""select ticket from trainer_billing.issue_tickets
            where entity_id=%s and document_id=%s and completed_at is not null""", (issuer, doc)).fetchall()
    with pg.connect(role="authenticated", user=owner, aal="aal1") as conn:
        response = _call(conn, _ISSUE, "render", {"p_ticket": str(ticket)})
        _require(response["completed"]["id"] == str(doc) and response["completed"]["number"] == number,
                 "A completed review should not require another render")
    with pg.connect(role="service_role") as conn:
        replay, = conn.execute(_FINAL, (ticket, owner, b64encode(pdf).decode())).fetchone()
        _require(replay == response["completed"], "Retry changed a finalized invoice")


def _retry_history(pg, owner, other, issuer, doc):
    with pg.connect() as conn:
        (payment, day, _), (reverse, _, original) = conn.execute("""select id,received_on,reverses
            from trainer_billing.settlements where entity_id=%s and document_id=%s and recorded_by=%s
            order by reverses nulls first""", (issuer, doc, owner)).fetchall()
        _require(original == payment, "Missing signed receipt link")
        (handoff, provider, reference, submitted), = conn.execute("""select id,provider,reference,submitted_on
            from trainer_billing.handoffs where entity_id=%s and document_id=%s and recorded_by=%s""",
                                                                  (issuer, doc, owner)).fetchall()
    identity = dict(p_entity=str(issuer), p_document=str(doc))
    pay = dict(identity, p_command=str(payment), p_date=day.isoformat(), p_method="transfer", p_amount=120)
    correction = dict(identity, p_command=str(reverse), p_receipt=str(payment))
    delivery = dict(identity, p_command=str(handoff), p_date=submitted.isoformat(),
                    p_provider=provider, p_reference=reference)
    actions = (("pay", pay), ("reverse", correction), ("handoff", delivery))
    with pg.connect(role="authenticated", user=owner, aal="aal1") as conn:
        before = _call(conn, _FOLLOW, "detail", identity)
        for action, args in actions:
            _require(_call(conn, _FOLLOW, action, args) == before, "Replay changed the billing history")
        _reject(conn, _FOLLOW, ("pay", Jsonb(dict(pay, p_amount=119))), "BILLING_COMMAND_CONFLICT")
        _reject(conn, _FOLLOW, ("handoff", Jsonb(dict(delivery, p_reference="OTHER"))), "BILLING_COMMAND_CONFLICT")
        _reject(conn, _FOLLOW, ("pay", Jsonb(dict(pay, p_command=str(uuid4()), p_amount=121))),
                "BILLING_INVALID_SETTLEMENT")
    with pg.connect(role="authenticated", user=other) as conn:
        for action, args in actions:
            _reject(conn, _FOLLOW, (action, Jsonb(args)), "BILLING_ACCESS_DENIED")


def _history(pg, owner, other, issuer, target, credited):
    with pg.connect() as conn:
        rows = conn.execute("""select document_id,number,snapshot,pdf,ubl from trainer_billing.issued_records
            where entity_id=%s and sequence_value>10000 order by sequence_value""", (issuer,)).fetchall()
        numbers = ["FA-10001", "FA-10002"] if credited else ["FA-10001"]
        _require([r[1] for r in rows] == numbers and str(rows[0][0]) == target["p_document"],
                 "Duplicate or missing invoice or credit note")
        links = conn.execute("""select original_id,credit_id from trainer_billing.credit_links
            where entity_id=%s""", (issuer,)).fetchall()
        _require(links == ([(rows[0][0], rows[1][0])] if credited else []), "Credit link mismatch")
        payments = conn.execute("""select count(*),sum(case when reverses is null then amount else -amount end)
            from trainer_billing.settlements where entity_id=%s and document_id=%s""", (issuer, rows[0][0])).fetchone()
        _require(payments == (2, 0), "Payment reversal or replay mismatch")

    documents = []
    with pg.connect(role="authenticated", user=owner, aal="aal1") as conn:
        for index, (doc, number, snapshot, pdf, xml) in enumerate(rows):
            entity = dict(target, p_document=str(doc))
            kind = "credit" if index else "invoice"
            frozen = json.loads(snapshot)
            _require(frozen["kind"] == kind and frozen["number"] == number
                     and frozen["amounts"]["gross"] == 120 and frozen["amounts"]["net"] == 100,
                     "Invalid immutable amounts")
            detail = _call(conn, _FOLLOW, "detail", entity)
            _require((detail["number"], detail["kind"], detail["gross"], detail["paid"], detail["remaining"])
                     == (number, kind, 120, 0, 0 if credited else 120), "Wrong invoice balance")
            if not index:
                payment, = detail["receipts"]
                _require(detail["credited"] is credited and payment["amount"] == 120 and payment["reversed"]
                         and payment["method"] == "transfer", "Incorrect payment history")
                handoff = detail["handoff"]
                _require(handoff["provider"] == "Plateforme de recette" and handoff["reference"] == "DEPOT-TEST-1",
                         "Missing manual handoff")
            if credited:
                late = dict(entity, p_command=str(uuid4()), p_amount=1,
                            p_date=detail["issued_on"], p_method="transfer")
                _reject(conn, _FOLLOW, ("pay", Jsonb(late)), "BILLING_INVALID_SETTLEMENT")
                documents.append(_originals(conn, entity, number, kind, {"pdf": pdf, "ubl": xml}))
        if credited:
            retry = dict(p_entity=str(issuer), p_original=target["p_document"], p_reason="Nouvelle tentative")
            _reject(conn, _ISSUE, ("review", Jsonb(retry)), "BILLING_CREDIT_UNAVAILABLE")
    with pg.connect(role="authenticated", user=other) as conn:
        for doc, *_ in rows:
            entity = dict(target, p_document=str(doc))
            for action, args in (("detail", entity), ("download", dict(entity, p_format="pdf"))):
                _reject(conn, _FOLLOW, (action, Jsonb(args)), "BILLING_ACCESS_DENIED")
    doc, number, _, pdf, _ = rows[-1]
    _replay(pg, owner, issuer, doc, number, pdf)
    if not credited:
        _retry_history(pg, owner, other, issuer, doc)
    return documents


def check(pg, browser):
    if type(pg) is not Cluster or not pg.started:
        raise RuntimeError("Disposable pilot cluster required")
    with pg.connect() as conn:
        (owner, issuer), (other, _) = conn.execute("""select user_id,entity_id
            from trainer_billing.pilot_seats join trainer_billing.memberships using(user_id)
            where enabled and permission='owner' order by slot""").fetchall()
        today, = conn.execute("select (now() at time zone 'Europe/Paris')::date").fetchone()
    target, draft = _configure(pg, owner, issuer, today)
    _preflight(pg, owner, other, issuer, target, draft)
    browser("issue")
    _history(pg, owner, other, issuer, target, False)
    print("PASS pilote · émission, règlement, correction et dépôt, rejeux sans doublon et accès croisés refusés")
    with pg.connect(role="postgres") as conn:
        conn.execute("delete from trainer_billing.live_issuers where entity_id=%s", (issuer,))
    with pg.connect(role="authenticated", user=owner, aal="aal1") as conn:
        _reject(conn, _FOLLOW, ("pay", Jsonb(dict(target, p_command=str(uuid4()), p_amount=1,
                 p_method="transfer", p_date=today.isoformat()))), "BILLING_ISSUE_DISABLED")
    browser("readonly")
    with pg.connect(role="postgres") as conn:
        conn.execute("insert into trainer_billing.live_issuers(entity_id) values (%s)", (issuer,))
    print("PASS pilote · émission suspendue, consultation des originaux maintenue sans écriture")
    browser("credit")
    documents = _history(pg, owner, other, issuer, target, True)
    validate(documents)
    print("PASS pilote · facture et avoir du navigateur, originaux PDF, XML UBL 2.1, EN 16931 et BR-FR")
