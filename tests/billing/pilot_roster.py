"""Read-only preflight for an initial cohort in a disposable billing Cluster.

The approved records are supplied independently, never inferred from the
database. The result describes one snapshot and cannot authorize a later action.
"""
from dataclasses import dataclass
from uuid import UUID

import psycopg

from cluster import Cluster


@dataclass(frozen=True, repr=False)
class Seat:
    slot: int
    account: UUID
    trainer: UUID
    # One explicit (issuing entity, permission) per trainer membership.
    grants: tuple[tuple[UUID, str], ...]


def _valid(seat):
    if (type(seat) is not Seat or type(seat.slot) is not int or not 1 <= seat.slot <= 5
            or not isinstance(seat.account, UUID) or not isinstance(seat.trainer, UUID)
            or not isinstance(seat.grants, tuple) or not seat.grants):
        return False
    entities = set()
    for pair in seat.grants:
        if not isinstance(pair, tuple) or len(pair) != 2:
            return False
        entity, permission = pair
        if not isinstance(entity, UUID) or entity in entities or permission not in ("owner", "editor", "reader"):
            return False
        entities.add(entity)
    return True


def _blocked(reason):
    return {"ready": False, "issues": [reason]}


def _approval(approved):
    if not isinstance(approved, (list, tuple)) or not 1 <= len(approved) <= 5:
        return None, _blocked("cohort_size")
    approved = tuple(approved)
    if not all(_valid(s) for s in approved):
        return None, _blocked("invalid_approval")
    expected = {s.slot: s for s in approved}
    if any(len({getattr(s, key) for s in approved}) != len(approved)
           for key in ("slot", "account", "trainer")):
        return None, _blocked("duplicate_approval")

    return expected, None


def _fixture_day(cluster, conn, *, read_only):
    local, today = conn.execute("""
        select current_setting('transaction_read_only') = %s
           and current_setting('transaction_isolation') = 'repeatable read'
           and current_setting('data_directory') = %s
           and current_user = 'fixture_owner' and current_database() = 'postgres'
           and inet_server_addr() = '127.0.0.1'::inet and inet_server_port() = %s,
           (transaction_timestamp() at time zone 'Europe/Paris')::date
    """, ("on" if read_only else "off", str((cluster.base / "data").resolve()), cluster.port)).fetchone()
    return today if local is True else None


def _compare(conn, today, expected, finish, *, active=None):
    issues = []
    # Default to a fully closed pilot. Only an individual admission may
    # supply a separate explicit list of already active seats.
    if conn.execute("select enabled from billing.pilot_control").fetchall() != [(active is not None,)]:
        issues.append("control_not_closed" if active is None else "control_not_open")
    seats = conn.execute("select slot,user_id,enabled from billing.pilot_seats order by slot").fetchall()
    for slot, account, enabled in seats:
        if enabled != (slot in (active or ())):
            issues.append(f"seat_enabled:{slot}" if enabled else f"seat_disabled:{slot}")
        if slot not in expected:
            issues.append(f"unexpected_seat:{slot}")
        elif account != expected[slot].account:
            issues.append(f"account_mismatch:{slot}")
    for slot in sorted(expected.keys() - {row[0] for row in seats}):
        issues.append(f"seat_missing:{slot}")
    for slot, seat in sorted(expected.items()):
        profiles = conn.execute("""
            select t.id from auth.users u join public.trainers t on t.user_id=u.id
            where u.id=%s
        """, (seat.account,)).fetchall()
        if profiles != [(seat.trainer,)]:
            issues.append(f"profile_mismatch:{slot}")
        grants = conn.execute("""
            select m.entity_id,m.permission from billing.memberships m
            join billing.entities e on e.id=m.entity_id and e.kind=m.entity_kind
            where m.user_id=%s and m.entity_kind='trainer'
        """, (seat.account,)).fetchall()
        if set(grants) != set(seat.grants):
            issues.append(f"grants_mismatch:{slot}")
    if finish is not None:
        return finish(conn, today, expected, issues)
    return {"ready": not issues, "issues": issues}


def _review_roster(cluster, approved, *, finish=None):
    """Optionally include other checks in this same verified read-only snapshot."""
    if type(cluster) is not Cluster or not cluster.started:
        return _blocked("fixture_required")
    expected, error = _approval(approved)
    if error:
        return error
    try:
        # Connect only via Cluster's authenticated loopback. A consistent
        # snapshot avoids mixing states from different operator changes.
        with cluster.connect() as conn:
            conn.execute("set transaction isolation level repeatable read, read only")
            today = _fixture_day(cluster, conn, read_only=True)
            if today is None:
                return _blocked("fixture_required")
            return _compare(conn, today, expected, finish)
    except psycopg.Error:
        # Never pass query diagnostics, identifiers or connection details to a report.
        return _blocked("check_unavailable")


def check_roster(cluster, approved):
    """Check one to five disabled seats. Return issue codes and seat numbers only."""
    return _review_roster(cluster, approved)
