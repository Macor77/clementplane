"""Build a second, mission-free simulation with real archived files on loopback."""
import base64
from contextlib import nullcontext
from datetime import timedelta
import hashlib
import json
from unittest.mock import patch
from uuid import uuid4

from cluster import Cluster
from evidence_lab import worker_connection
from phone_backend import _request
from services.billing import pdf_worker
from services.billing.evidence import EvidenceGateway
from test_account_recovery import financial
from test_auxiliary_files import png
from test_evidence_intake import attachment, download, sign_in


def _original(conn, entity):
    rows = conn.execute("""
        select d.id,d.customer_id,a.sha256,
               (select count(*) from billing.mission_postings m
                 where (m.entity_id,m.document_id)=(d.entity_id,d.id))
        from billing.documents d join billing.archives a
          on (a.entity_id,a.document_id)=(d.entity_id,d.id)
        where d.entity_id=%s and d.number='QA-0001' and d.status='issued'
          and d.snapshot->'simulation'='true'::jsonb
          and a.format='snapshot-json-v1' and a.content=convert_to(d.snapshot::text,'UTF8')
    """, (entity,)).fetchall()
    if len(rows) != 1 or rows[0][3] != 2:
        raise RuntimeError("Expected the two-mission phone fixture")
    return rows[0]


def populate(lab, av):
    """Return only the synthetic IDs and independent file digests, never a session."""
    pg = lab._pg
    if type(pg) is not Cluster or not pg.started:
        raise RuntimeError("Disposable database required")
    token = sign_in(lab.auth, lab.accounts[0])
    try:
        [grant] = financial(lab.rest, token, "/pilot_access")
        entity, owner = grant["entity_id"], grant["account_id"]
        with pg.connect() as conn:
            if not conn.execute("""
                select inet_server_addr()=inet '127.0.0.1' and inet_server_port()=%s
                  and current_user='fixture_owner' and current_setting('data_directory')=%s
                  and (select count(*) from billing.documents)=1
                  and not exists(select from billing.evidence)
                  and not exists(select from billing.pdf_jobs)
                  and not exists(select from billing.pdf_copies)
            """, (pg.port, str(pg.base / "data"))).fetchone()[0]:
                raise RuntimeError("Expected an unused local rehearsal")
            original = _original(conn, entity)
            today = conn.execute("select (now() at time zone 'Europe/Paris')::date").fetchone()[0]
            conn.execute("insert into billing.pdf_issuers values (%s)", (entity,))

        document = str(uuid4())
        scope = {"p_entity": entity, "p_document": document}
        content = {"service_date": str(today), "due_date": str(today + timedelta(days=15)),
                   "lines": [{"label": "Formation fictive", "unit": "jour", "quantity": "1",
                              "unit_price": "100", "regime": "standard", "vat_rate": "20"}]}
        financial(lab.rest, token, "/rpc/save_draft", {
            **scope, "p_command": str(uuid4()), "p_revision": 0, "p_customer": str(original[1]),
            "p_kind": "invoice", "p_original": None, "p_content": content,
        })
        issued = financial(lab.rest, token, "/rpc/issue_simulation", {
            **scope, "p_command": str(uuid4()), "p_revision": 1,
        })
        if issued["number"] != "QA-0002" or pdf_worker.process_pdf(pg.connect, entity) != "stored":
            raise RuntimeError("Missing second invoice or original PDF")
        copy = financial(lab.rest, token, "/rpc/document_pdf", scope)
        pdf = base64.b64decode("".join(copy["base64"].split()), validate=True)
        pdf_digest = hashlib.sha256(pdf).hexdigest()
        if (copy["state"], copy["number"], copy["sha256"]) != ("ready", "QA-0002", pdf_digest):
            raise RuntimeError("Unexpected archived PDF")

        financial(lab.rest, token, "/rpc/record_action", {
            **scope, "p_command": str(uuid4()), "p_kind": "open_case", "p_data": {"type": "dispute"},
        })
        image = png(16)
        item = attachment(scope, image)
        gateway = EvidenceGateway(lab.rest, worker_connection(pg), av.scan)
        # Only the local, undated test rule needs a synthetic timestamp.
        clock = nullcontext() if av.official or av.age is not None else patch.object(av, "age", timedelta(hours=1))
        with clock:
            response = gateway.submit("Bearer " + token, json.dumps(item).encode())
        if response != (200, item["p_command"]) or download(lab.rest, token, item) != image:
            raise RuntimeError("Evidence intake or readback failed")
    finally:
        _request(lab.auth, "/logout", data={}, token=token)

    evidence_digest = hashlib.sha256(image).hexdigest()
    with pg.connect() as conn:
        if _original(conn, entity) != original:
            raise RuntimeError("First invoice changed")
        rows = conn.execute("""
            select a.content from billing.documents d
              join billing.archives a on (a.entity_id,a.document_id)=(d.entity_id,d.id)
              join billing.pdf_copies p on (p.entity_id,p.document_id)=(d.entity_id,d.id)
              join billing.evidence e on (e.entity_id,e.document_id)=(d.entity_id,d.id)
            where d.entity_id=%s and d.id=%s and d.status='issued' and d.number='QA-0002'
              and d.snapshot->'simulation'='true'::jsonb and d.snapshot->'pdf_archive'='1'::jsonb
              and a.content=convert_to(d.snapshot::text,'UTF8') and a.sha256=p.source_sha256
              and encode(p.sha256,'hex')=%s and encode(e.digest,'hex')=%s and e.id=%s and e.actor=%s
              and not exists(select from billing.mission_postings where document_id=d.id)
              and (select count(*) from billing.evidence)=1
              and not exists(select from billing.pdf_jobs) and not exists(select from billing.dispatches)
              and not exists(select from public.email_logs) and not exists(select from auth.sessions)
        """, (entity, document, pdf_digest, evidence_digest, item["p_command"], owner)).fetchall()
    if len(rows) != 1:
        raise RuntimeError("Incomplete simulation or unexpected side effects")
    return {"entity": entity, "document": document, "owner": owner, "evidence": item["p_command"],
            "pdf_sha256": pdf_digest, "evidence_sha256": evidence_digest,
            "archive_sha256": hashlib.sha256(rows[0][0]).hexdigest()}
