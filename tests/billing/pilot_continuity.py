"""Reopening check for an isolated pilot. No activation or data repair.

The operator supplies the original opening decision and an independently
retained inventory for each issuer. Never build the expected inventory
from the database being checked.
"""
from dataclasses import dataclass
import re
from uuid import UUID

from pilot_readiness import _review_plans
from pilot_series import SeriesPlan, _opening, _series_status
from services.billing.fixture_vault import verify_series


@dataclass(frozen=True, repr=False)
class ArchiveLine:
    document: UUID
    number: str
    sha256: str  # snapshot-json-v1 bytes, not a re-encoded JSON object
    pdf_sha256: str | None = None  # Only legacy snapshots have no archived PDF.


@dataclass(frozen=True, repr=False)
class EvidenceLine:
    attachment: UUID
    document: UUID
    sha256: str
    metadata_sha256: str


@dataclass(frozen=True, repr=False)
class ContinuityPlan:
    opening: SeriesPlan
    archives: tuple[ArchiveLine, ...]  # ordered by issuance, last approved number at the end
    expected_next: str
    # Full exported rows ordered by UUID. An explicit empty tuple is required
    # for an empty collection, even for the new fifth issuer.
    draft_digests: tuple[str, ...] | None = None
    action_digests: tuple[str, ...] | None = None
    evidence: tuple[EvidenceLine, ...] | None = None

    @property
    def entity(self):
        return self.opening.entity if type(self.opening) is SeriesPlan else None


def _digest(value):
    return type(value) is str and re.fullmatch(r"[a-f0-9]{64}", value) is not None


def _ledger_issues(conn, plan):
    # Match the owner's export (prepare_export) without running that RPC or
    # retrieving customer content. Hash PostgreSQL's JSONB directly to preserve
    # amounts, decimal scale, and the original association with issuer and item.
    conn.execute("set local time zone 'UTC'")
    drafts, actions = conn.execute("""
        select array(select encode(sha256(convert_to(to_jsonb(d)::text,'UTF8')),'hex')
                     from billing.documents d
                     where d.entity_id=%s and d.status='draft' and d.discarded_at is null
                     order by d.id),
               array(select encode(sha256(convert_to(to_jsonb(a)::text,'UTF8')),'hex')
                     from billing.actions a where a.entity_id=%s order by a.id)
    """, (plan.entity, plan.entity)).fetchone()
    issues = []
    if tuple(drafts) != plan.draft_digests:
        issues.append("draft_mismatch")
    if tuple(actions) != plan.action_digests:
        issues.append("actions_mismatch")
    # Compare original bytes as well as the stored digest and ownership.
    # Keep filenames, file content and authorization tokens out of the report.
    actual = conn.execute("""
        select id, document_id, encode(digest,'hex'),
               encode(sha256(convert_to(jsonb_build_array(name,kind,at)::text,'UTF8')),'hex'),
               digest=sha256(bytes)
        from billing.evidence where entity_id=%s order by id
    """, (plan.entity,)).fetchall()
    if (len(actual) != len(plan.evidence) or
            any(valid is not True or EvidenceLine(key, doc, digest, meta) != line
                for (key, doc, digest, meta, valid), line in zip(actual, plan.evidence))):
        issues.append("evidence_mismatch")
    return issues


def _verify(conn, today, plan):
    start = plan.opening
    first = _opening(start, today)
    # This includes the closed-state, issuer, SIREN and owner checks. Only
    # already_issued can lead to the independent reconciliation below.
    status = _series_status(conn, start, first)
    if status["status"] == "ready":
        return ["series_uninitialized"]
    if status["issues"] not in ([], ["already_issued"]):
        return status["issues"]

    if type(plan.archives) is not tuple or type(plan.expected_next) is not str:
        return ["invalid_inventory"]
    for collection in (plan.draft_digests, plan.action_digests):
        if (type(collection) is not tuple or not all(_digest(value) for value in collection)
                or len(set(collection)) != len(collection)):
            return ["invalid_inventory"]
    last = first + len(plan.archives)
    if last >= 999_999_999_999_999:
        return ["series_exhausted"]
    approved = {}
    for position, line in enumerate(plan.archives, 1):
        if (type(line) is not ArchiveLine or type(line.document) is not UUID
                or type(line.number) is not str or not _digest(line.sha256)
                or (line.pdf_sha256 is not None and not _digest(line.pdf_sha256))):
            return ["invalid_inventory"]
        if (line.document in approved
                or line.number != start.prefix + str(first + position).zfill(start.min_digits)):
            return ["inventory_sequence"]
        approved[line.document] = line

    if type(plan.evidence) is not tuple:
        return ["invalid_inventory"]
    previous = None
    for entry in plan.evidence:
        if (type(entry) is not EvidenceLine or type(entry.attachment) is not UUID
                or type(entry.document) is not UUID or entry.document not in approved
                or not _digest(entry.sha256) or not _digest(entry.metadata_sha256)
                or (previous is not None and entry.attachment <= previous)):
            return ["invalid_inventory"]
        previous = entry.attachment

    series = conn.execute("select to_jsonb(s) from billing.series s where entity_id=%s",
                          (start.entity,)).fetchone()
    if not series:
        return ["series_uninitialized"]
    counter = series[0]
    if (counter["prefix"], counter["min_digits"], counter["last_value"]) != (start.prefix, start.min_digits, last):
        return ["counter_mismatch"]
    origin = {"prefix": start.prefix, "min_digits": start.min_digits, "last_value": first,
              "date": start.last_issue_date.isoformat() if start.last_issue_date else None}
    starts = conn.execute("""select details from billing.access_history
        where entity_id=%s and change='series.INSERT'""", (start.entity,)).fetchall()
    if starts != [(origin,)]:
        return ["opening_mismatch"]

    # Include missing archives, orphan archives and drafts with an archive.
    # Check the PDF marker at issuance, independently of today's PDF settings.
    # No customer details or archive contents leave the query.
    rows = conn.execute("""
        select d.id,d.number,d.snapshot->>'issued_on',encode(a.sha256,'hex'),
               d.status='issued' and d.discarded_at is null and d.number=d.snapshot->>'number'
               and d.snapshot->'seller'->>'siren'=%s and d.kind=d.snapshot->>'kind'
               and d.snapshot->>'issued_on'=to_char(d.issued_at at time zone 'Europe/Paris','YYYY-MM-DD')
               and a.format='snapshot-json-v1' and a.content=convert_to(d.snapshot::text,'UTF8')
               and a.sha256=sha256(a.content),
               encode(p.sha256,'hex'),
               case when d.snapshot ? 'pdf_archive' then
                   d.snapshot->'pdf_archive'='1'::jsonb and p.document_id is not null
                   and p.source_sha256=a.sha256 and p.sha256=sha256(p.content)
               else p.document_id is null end
        from billing.documents d full join billing.archives a
          on (d.entity_id,d.id)=(a.entity_id,a.document_id)
        full join billing.pdf_copies p on (d.entity_id,d.id)=(p.entity_id,p.document_id)
        where coalesce(d.entity_id,a.entity_id,p.entity_id)=%s
          and (d.status='issued' or a.document_id is not null or p.document_id is not null)
    """, (start.siren, start.entity)).fetchall()
    issued = {}
    for doc, number, day, digest, valid, pdf_digest, pdf_valid in rows:
        line = approved.get(doc)
        if valid is not True or doc in issued or line is None or (line.number, line.sha256) != (number, digest):
            return ["archive_mismatch"]
        if pdf_valid is not True or line.pdf_sha256 != pdf_digest:
            return ["pdf_mismatch"]
        issued[doc] = {"number": number, "issued_on": day}
    if issued.keys() != approved.keys():
        return ["archive_mismatch"]

    # The vault verifies chronology, width and number continuity, including
    # the last date. No export RPC is called because it would log a new export.
    try:
        verify_series({"series": counter, "access_history": [{"change": "series.INSERT", "details": origin}]}, issued)
    except ValueError:
        return ["series_discontinuity"]
    if counter["last_issue_date"] and counter["last_issue_date"] > today.isoformat():
        return ["series_future"]
    # Also refuse an external reference within the post-opening range, not
    # just a future number that would conflict with the next issuance.
    upcoming, conflict = conn.execute("""
        select billing.series_number(prefix,last_value+1,min_digits),
               billing.external_series_conflict(entity_id,prefix,%s::bigint,min_digits)
        from billing.series where entity_id=%s
    """, (first, start.entity)).fetchone()
    if conflict:
        return ["external_conflict"]
    if plan.expected_next != upcoming or upcoming != start.prefix + str(last + 1).zfill(start.min_digits):
        return ["next_mismatch"]
    return _ledger_issues(conn, plan)


def check_continuity(cluster, approved, plans):
    """Check all disabled seats and all issuers in one local read-only snapshot."""
    return _review_plans(cluster, approved, plans, ContinuityPlan, _verify)
