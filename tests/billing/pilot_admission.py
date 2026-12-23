"""Add one independent owner in the disposable Cluster, never on a remote project."""
from uuid import UUID

import psycopg

from cluster import Cluster
from pilot_rehearsal import _observe
from pilot_roster import _approval, _compare, _fixture_day
from pilot_series import SeriesPlan, _insert_series, _issuer_status, _opening


class _Refused(Exception):
    """Abort the transaction even if a final check fails after the update."""


def _blocked(*issues):
    return {"admitted": False, "issues": list(issues)}


def admit_owner(cluster, approved, plan, *, slot, active):
    """One new disabled seat and its own unused series. No bulk or implicit grant.

    'approved' includes existing seats (even suspended ones) and the newcomer.
    'active' is the independent list of seats that must already be active.
    """
    if type(cluster) is not Cluster or not cluster.started:
        return _blocked("fixture_required")
    expected, error = _approval(approved)
    if error:
        return _blocked(*error["issues"])
    current = tuple(active) if type(active) in (tuple, list) else ()
    if (type(slot) is not int or slot not in expected or not current or slot in current
            or any(type(n) is not int or n not in expected for n in current)
            or len(set(current)) != len(current)):
        return _blocked("invalid_selection")
    seat = expected[slot]
    if (type(plan) is not SeriesPlan or type(plan.entity) is not UUID
            or seat.grants != ((plan.entity, "owner"),)
            or any(entity == plan.entity for n, other in expected.items() if n != slot
                   for entity, _ in other.grants)):
        return _blocked("independent_owner_required")

    try:
        # Never change the global switch or existing accounts. Fail fast if an
        # operator is writing. Ordinary readers keep their existing view.
        with cluster.connect() as conn:
            conn.execute("set transaction isolation level repeatable read, read write")
            conn.execute("""
                lock table billing.pilot_control, billing.pilot_seats, auth.users, public.trainers,
                    billing.memberships, billing.entities, billing.mission_postings, billing.series,
                    billing.access_history, billing.documents in share row exclusive mode nowait
            """)
            today = _fixture_day(cluster, conn, read_only=False)
            if today is None:
                return _blocked("fixture_required")
            report = _compare(conn, today, expected, None, active=current)
            if not report["ready"]:
                return _blocked(*report["issues"])
            last = _opening(plan, today)
            if isinstance(last, str):
                return _blocked(last)
            if conn.execute("""
                select exists(select from billing.memberships where entity_id=%s and user_id<>%s)
                    or exists(select from billing.documents where entity_id=%s)
            """, (plan.entity, seat.account, plan.entity)).fetchone() != (False,):
                return _blocked("issuer_not_empty")
            status = _issuer_status(conn, plan, last)
            if status["status"] != "ready":
                return _blocked(*(status["issues"] or ["existing_series"]))
            before = _observe(conn, expected, current)
            if before:
                return _blocked(*before)
            _insert_series(conn, plan, last)
            if _issuer_status(conn, plan, last)["status"] != "already_initialized":
                raise _Refused("series_mismatch")
            rows = conn.execute("""
                update billing.pilot_seats set enabled=true
                where slot=%s and user_id=%s and not enabled returning slot,user_id
            """, (slot, seat.account)).fetchall()
            if rows != [(slot, seat.account)]:
                raise _Refused("selection_mismatch")
            after = (*current, slot)
            report = _compare(conn, today, expected, None, active=after)
            if not report["ready"]:
                raise _Refused(*report["issues"])
            issues = _observe(conn, expected, after)
            if issues:
                raise _Refused(*issues)
        return {"admitted": True, "slot": slot, "issues": []}
    except _Refused as refused:
        return _blocked(*refused.args)
    except psycopg.errors.LockNotAvailable:
        return _blocked("concurrent_change")
    except psycopg.Error:
        return _blocked("check_unavailable")
