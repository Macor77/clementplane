"""Operator rehearsal for a single issuer in the disposable billing Cluster.

The approved references and confirmations come from outside Clementplane.
No mission, customer or draft can determine the opening number.
"""
from dataclasses import dataclass
from datetime import date
import re
from uuid import UUID

import psycopg

from cluster import Cluster


@dataclass(frozen=True, repr=False)
class SeriesPlan:
    entity: UUID
    siren: str
    mode: str  # first or resume
    prefix: str
    min_digits: int
    expected_next: str
    issuer_confirmed: bool
    last_reference: str | None = None
    last_issue_date: date | None = None
    reconciled: bool = False
    previous_stopped: bool = False


def _opening(plan, today):
    """Return the last used counter or a non-sensitive rejection code."""
    if (type(plan) is not SeriesPlan or type(plan.entity) is not UUID
            or type(plan.siren) is not str or not re.fullmatch(r"[0-9]{9}", plan.siren)
            or type(plan.prefix) is not str or not re.fullmatch(r"[A-Za-z0-9/-]{0,23}[A-Za-z/-]", plan.prefix)
            or type(plan.min_digits) is not int or not 1 <= plan.min_digits <= 15
            or type(plan.expected_next) is not str or plan.mode not in ("first", "resume")):
        return "invalid_plan"
    if plan.issuer_confirmed is not True:
        return "issuer_confirmation_required"
    if plan.mode == "first":
        if (plan.last_reference is not None or plan.last_issue_date is not None
                or plan.reconciled is not False or plan.previous_stopped is not False):
            return "unexpected_history"
        last = 0
    else:
        if plan.reconciled is not True or plan.previous_stopped is not True:
            return "handover_incomplete"
        if type(plan.last_issue_date) is not date or plan.last_issue_date > today:
            return "invalid_date"
        if type(plan.last_reference) is not str or not plan.last_reference.startswith(plan.prefix):
            return "invalid_reference"
        suffix = plan.last_reference[len(plan.prefix):]
        if not re.fullmatch(r"[0-9]{1,15}", suffix):
            return "invalid_reference"
        last = int(suffix)
        if not 1 <= last <= 999_999_999_999_998 or suffix != str(last).zfill(plan.min_digits):
            return "invalid_reference"
    if plan.prefix + str(last + 1).zfill(plan.min_digits) != plan.expected_next:
        return "next_mismatch"
    return last


def _blocked(reason):
    return {"ready": False, "status": "blocked", "issues": [reason]}


def _series_status(conn, plan, last, *, lock=False):
    """Validate an opening in the caller's verified snapshot. Never insert here."""
    if isinstance(last, str):
        return _blocked(last)
    if lock:
        # Keep the pilot closed and serialize starts, including an empty series table.
        conn.execute("lock table billing.pilot_control, billing.pilot_seats, billing.memberships, "
                     "billing.mission_postings in share mode")
        conn.execute("lock table billing.series in share row exclusive mode")
    if (conn.execute("select enabled from billing.pilot_control").fetchall() != [(False,)]
            or conn.execute("select 1 from billing.pilot_seats where enabled").fetchone()):
        return _blocked("pilot_not_closed")
    return _issuer_status(conn, plan, last, lock=lock)


def _issuer_status(conn, plan, last, *, lock=False):
    """Caller must already have checked the switch and validated the opening."""
    if not conn.execute("""
        select 1 from billing.entities e where id=%s and siren=%s and kind='trainer'
          and exists (select from billing.memberships m join billing.pilot_seats p using (user_id)
                      where m.entity_id=e.id and m.permission='owner')
    """ + (" for update" if lock else ""), (plan.entity, plan.siren)).fetchone():
        return _blocked("issuer_mismatch")
    if conn.execute("select 1 from billing.documents where entity_id=%s and status='issued'",
                    (plan.entity,)).fetchone():
        return _blocked("already_issued")
    # Compare the independently approved number with the actual issuance formatter.
    number = conn.execute("select billing.series_number(%s,%s::bigint,%s::integer)",
                          (plan.prefix, last + 1, plan.min_digits)).fetchone()[0]
    if number != plan.expected_next:
        return _blocked("format_mismatch")
    if conn.execute("select billing.external_series_conflict(%s,%s,%s::bigint,%s::integer)",
                    (plan.entity, plan.prefix, last, plan.min_digits)).fetchone()[0]:
        return _blocked("external_conflict")
    existing = conn.execute("""
        select prefix, last_value, last_issue_date, min_digits from billing.series where entity_id=%s
    """, (plan.entity,)).fetchone()
    starts = conn.execute("""
        select details from billing.access_history where entity_id=%s and change='series.INSERT'
    """, (plan.entity,)).fetchall()
    opening = (plan.prefix, last, plan.last_issue_date, plan.min_digits)
    if existing is not None or starts:
        approval = {"prefix": plan.prefix, "min_digits": plan.min_digits, "last_value": last,
                    "date": plan.last_issue_date.isoformat() if plan.last_issue_date else None}
        if existing != opening or starts != [(approval,)]:
            return _blocked("series_conflict")
        return {"ready": True, "status": "already_initialized", "issues": []}
    return {"ready": True, "status": "ready", "issues": []}


def _insert_series(conn, plan, last):
    conn.execute("""
        insert into billing.series(entity_id,prefix,last_value,last_issue_date,min_digits)
        values (%s,%s,%s,%s,%s)
    """, (plan.entity, plan.prefix, last, plan.last_issue_date, plan.min_digits))


def _review(cluster, plan, *, write):
    if type(cluster) is not Cluster or not cluster.started:
        return _blocked("fixture_required")
    try:
        with cluster.connect() as conn:
            if not write:
                conn.execute("set transaction isolation level repeatable read, read only")
            local, today = conn.execute("""
                select current_setting('data_directory') = %s
                   and current_setting('transaction_read_only') = %s
                   and current_user = 'fixture_owner' and current_database() = 'postgres'
                   and inet_server_addr() = '127.0.0.1'::inet and inet_server_port() = %s,
                   (clock_timestamp() at time zone 'Europe/Paris')::date
            """, (str((cluster.base / "data").resolve()), "off" if write else "on", cluster.port)).fetchone()
            if not local:
                return _blocked("fixture_required")
            last = _opening(plan, today)
            result = _series_status(conn, plan, last, lock=write)
            if write and result["status"] == "ready":
                _insert_series(conn, plan, last)
                result["status"] = "initialized"
            return result
    except psycopg.Error:
        return _blocked("check_unavailable")


def check_series(cluster, plan):
    """Read-only preflight. This snapshot cannot authorize a future initialization."""
    return _review(cluster, plan, write=False)


def initialize_series(cluster, plan):
    """Repeat every check under lock and set the opening counter at most once."""
    return _review(cluster, plan, write=True)
