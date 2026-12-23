"""A trusted archive write in the disposable cluster, never a delivery or issuance API."""
from datetime import timedelta
from hashlib import sha256
import json
from uuid import uuid4

from psycopg import errors
from psycopg.types.json import Jsonb

from cluster import Cluster


_INSERT = """insert into trainer_billing.issued_records
    (entity_id,document_id,revision,sequence_value,number,issued_on,snapshot,pdf,ubl)
    values (%(entity_id)s,%(document_id)s,%(revision)s,%(sequence_value)s,%(number)s,%(issued_on)s,
            %(snapshot)s,%(pdf)s,%(ubl)s)"""
_RPC = "select public.trainer_billing(%s,%s)"


def _pdf(day):
    """A small, readable, one-page specimen. Write the cross-reference table in memory."""
    stream = (f"BT /F1 30 Tf 50 740 Td (SPECIMEN) Tj /F1 16 Tf 0 -45 Td "
              f"(FA-10000   {day}) Tj 0 -30 Td (560 EUR HT   672 EUR TTC) Tj ET\n").encode()
    objects = (
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"endstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    )
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf.extend(f"{i} 0 obj\n".encode() + body + b"\nendobj\n")
    start = len(pdf)
    pdf.extend(b"xref\n0 6\n0000000000 65535 f \n")
    for offset in offsets:
        pdf.extend(f"{offset:010d} 00000 n \n".encode())
    pdf.extend(f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n".encode())
    return bytes(pdf)


def _xml(day):
    # This fixture checks preservation of the original bytes, not UBL compliance.
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
 xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
 <cbc:ID>FA-10000</cbc:ID><cbc:IssueDate>{day}</cbc:IssueDate><cbc:Note>SPECIMEN</cbc:Note>
 <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
</Invoice>""".encode()


def _reject(conn, statement, params, *reasons):
    try:
        with conn.transaction():
            conn.execute(statement, params)
    except errors.RaiseException as exc:
        if exc.diag.message_primary not in reasons:
            raise
    except errors.InsufficientPrivilege:
        if "42501" not in reasons:
            raise
    else:
        raise RuntimeError("Missing pilot rejection " + reasons[0])


def _json(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False).encode()


def check(pg):
    if type(pg) is not Cluster or not pg.started:
        raise RuntimeError("Disposable pilot cluster required")
    with pg.connect() as conn:
        (owner, issuer), (_, other) = conn.execute("""select user_id,entity_id
            from trainer_billing.pilot_seats join trainer_billing.memberships using(user_id)
            where enabled and permission='owner' order by slot""").fetchall()
        today, = conn.execute("select (now() at time zone 'Europe/Paris')::date").fetchone()
        if conn.execute("""select from pg_roles where rolname in
            ('anon','authenticated','service_role','trainer_billing_writer')
            and has_any_column_privilege(oid,'trainer_billing.issued_records','SELECT,INSERT,UPDATE')""").fetchone():
            raise RuntimeError("Unexpected archive privileges")

    doc = uuid4()
    with pg.connect(role="authenticated", user=owner) as conn:
        identity = {"p_entity": str(issuer)}
        workspace, = conn.execute(_RPC, ("workspace", Jsonb(identity))).fetchone()
        original, = workspace["documents"]
        mission = workspace["missions"][0]
        link = {"origin": mission["origin"], "id": mission["mission_id"], "line_number": 1, "allocation": "final"}
        find = ("draft_for_mission", Jsonb(dict(identity, p_origin=link["origin"], p_mission=link["id"])))
        details = conn.execute(_RPC, ("document", Jsonb(dict(identity, p_document=original["id"])))).fetchone()[0]
        content = dict(details["content"], missions=[link])
        line, = content["lines"]
        content["lines"] = [dict(line, quantity="2", unit_price="280", discount_pct="0",
                                 regime="standard", vat_rate="20")]
        target = dict(identity, p_document=str(doc))
        create = dict(target, p_customer=details["customer_id"], p_command=str(uuid4()), p_kind="invoice",
                      p_original=None, p_revision=0, p_content=content)
        conn.execute(_RPC, ("save_draft", Jsonb(create)))
        if conn.execute(_RPC, find).fetchone()[0] != str(doc):
            raise RuntimeError("Missing final reservation before archival")
        saved = conn.execute(_RPC, ("document", Jsonb(target))).fetchone()[0]
        if (saved["id"], saved["revision"], saved["net"], saved["gross"]) != (str(doc), 1, 560, 672):
            raise RuntimeError("Invalid archive source")

    snapshot = dict(entity_id=str(issuer), document_id=str(doc), revision=1, number="FA-10000",
                    issued_on=today.isoformat(), amounts={"gross": 672, "net": 560, "tax": 112},
                    buyer={"name": "Atelier fictif du canal"}, customer_id=saved["customer_id"], content=content,
                    specimen="SPECIMEN")
    row = dict(entity_id=issuer, document_id=doc, revision=1, sequence_value=10000, number="FA-10000",
               issued_on=today, snapshot=_json(snapshot), pdf=_pdf(today), ubl=_xml(today))
    with pg.connect(role="postgres") as conn:
        for patch in ({"sequence_value": 10001, "number": "FA-10001"}, {"number": "FA-0000"},
                      {"issued_on": today + timedelta(days=2)}, {"issued_on": today - timedelta(days=3)},
                      {"entity_id": other, "number": "FA-0001", "sequence_value": 1}):
            _reject(conn, _INSERT, {**row, **patch}, "BILLING_ARCHIVE_SERIES")
        for patch in ({"revision": 2}, {"document_id": uuid4()}):
            _reject(conn, _INSERT, {**row, **patch}, "BILLING_ARCHIVE_DRAFT")
        with conn.transaction(force_rollback=True):
            conn.execute("update trainer_billing.draft_sources set allocation='partial' where document_id=%s", (doc,))
            _reject(conn, _INSERT, row, "BILLING_ARCHIVE_DRAFT")
        for patch in ({"number": "FA-0001"}, {"document_id": original["id"]}, {"entity_id": str(other)},
                      {"revision": 2}, {"content": {}}, {"buyer": {}}, {"issued_on": "2000-01-01"}, {"amounts": {"gross": 671, "net": 560}},
                      {"amounts": {"gross": 672, "net": 559}}):
            _reject(conn, _INSERT, dict(row, snapshot=_json({**snapshot, **patch})), "BILLING_ARCHIVE_CONTENT")
        duplicate = b'{"revision":1,' + row["snapshot"][1:]
        for patch in ({"snapshot": duplicate}, {"snapshot": b"{"}, {"pdf": b""}, {"ubl": b""}):
            _reject(conn, _INSERT, {**row, **patch}, "BILLING_ARCHIVE_CONTENT")
        # A rolled-back write must not consume the opening number or freeze the source.
        with conn.transaction(force_rollback=True):
            conn.execute(_INSERT, row)
        conn.execute(_INSERT, row)
        _reject(conn, _INSERT, row, "BILLING_ARCHIVE_LOCKED")
        _reject(conn, _INSERT, dict(row, document_id=original["id"], revision=original["revision"]),
                "BILLING_ARCHIVE_SERIES")
        for statement in (
            "update trainer_billing.issued_records set pdf='x' where document_id=%s",
            "delete from trainer_billing.issued_records where document_id=%s",
            "update trainer_billing.documents set revision=revision+1 where id=%s",
            "delete from trainer_billing.documents where id=%s",
            "delete from trainer_billing.draft_sources where document_id=%s",
        ):
            _reject(conn, statement, (doc,), "BILLING_ARCHIVE_LOCKED")

    with pg.connect(role="authenticated", user=owner) as conn:
        edit = dict(create, p_command=str(uuid4()), p_revision=1, p_content=dict(content, missions=[]))
        discard = dict(target, p_command=str(uuid4()), p_revision=1)
        for action, args in (("save_draft", edit), ("discard_draft", discard)):
            _reject(conn, _RPC, (action, Jsonb(args)), "BILLING_REVISION_CONFLICT", "BILLING_ARCHIVE_LOCKED", "42501")
        if conn.execute(_RPC, ("document", Jsonb(target))).fetchone()[0] is not None:
            raise RuntimeError("Archived record still exposed as draft")
        options, = conn.execute(_RPC, ("mission_options_for_invoice", Jsonb(identity))).fetchone()
        if conn.execute(_RPC, find).fetchone()[0] is not None or any(
                (r["origin"], r["mission_id"]) == (link["origin"], link["id"]) for r in options):
            raise RuntimeError("An archived mission is still available")
        for allocation in ("partial", "final"):
            again = dict(create, p_command=str(uuid4()), p_document=str(uuid4()),
                         p_content=dict(content, missions=[dict(link, allocation=allocation)]))
            _reject(conn, _RPC, ("save_draft", Jsonb(again)), "BILLING_MISSION_UNAVAILABLE")
    with pg.connect(role="postgres") as conn:
        actual = conn.execute("""select snapshot,pdf,ubl,snapshot_sha256,pdf_sha256,ubl_sha256
            from trainer_billing.issued_records where entity_id=%s and document_id=%s""", (issuer, doc)).fetchall()
        originals = (row["snapshot"], row["pdf"], row["ubl"])
        if actual != [originals + tuple(sha256(data).digest() for data in originals)]:
            raise RuntimeError("Archive content or digest mismatch")
    print("PASS pilote · archive spécimen, numéro unique, brouillon figé, empreintes et originaux vérifiés")
    return issuer, doc
