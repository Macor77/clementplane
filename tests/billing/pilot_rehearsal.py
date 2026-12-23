"""Rehearse the final switch. Disposable Cluster only, no commit path."""
import json

import psycopg

from cluster import Cluster
from pilot_continuity import ContinuityPlan, _verify
from pilot_readiness import _plan_review, _verify_opening
from pilot_roster import _approval, _compare, _fixture_day
from pilot_series import SeriesPlan


def _blocked(*issues):
    return {"rehearsed": False, "issues": list(issues)}


def _observe(conn, expected, active):
    """Use the same transaction, but check the actual authenticated projection."""
    entities = sorted({entity for seat in expected.values() for entity, _ in seat.grants})
    issues = []
    conn.execute("set local role authenticated")
    for slot, seat in sorted(expected.items()):
        claims = {"sub": str(seat.account), "role": "authenticated", "aal": "aal1"}
        conn.execute("select set_config('request.jwt.claims',%s,true)", (json.dumps(claims),))
        grants = dict(seat.grants) if slot in active else {}
        rows = conn.execute("""
            select account_id,trainer_id,entity_id,permission from billing_api.pilot_access
        """).fetchall()
        wanted = [(seat.account, seat.trainer, entity, role) for entity, role in grants.items()]
        if sorted(rows) != sorted(wanted):
            issues.append(f"access_mismatch:{slot}")
        # A correct menu is insufficient. Verify reads and writes for each issuer,
        # including unrelated issuers, shared entities and read-only accounts.
        access = conn.execute("""
            select id, billing.permitted(id,false), billing.permitted(id,true)
            from unnest(%s::uuid[]) as issuers(id) order by id
        """, (entities,)).fetchall()
        if access != [(e, e in grants, grants.get(e) in ("owner", "editor")) for e in entities]:
            issues.append(f"permissions_mismatch:{slot}")
    conn.execute("reset role")
    conn.execute("select set_config('request.jwt.claims','{}',true)")
    return issues


def _simulate(conn, expected, selected):
    rows = conn.execute("""
        update billing.pilot_seats set enabled=true where not enabled and slot=any(%s)
        returning slot,user_id
    """, (list(selected),)).fetchall()
    if sorted(rows) != [(slot, expected[slot].account) for slot in sorted(selected)]:
        return _blocked("selection_mismatch")
    # Seats alone must never expose an issuer with the global switch closed.
    issues = _observe(conn, expected, ())
    if issues:
        return _blocked(*issues)
    if conn.execute("update billing.pilot_control set enabled=true where not enabled").rowcount != 1:
        return _blocked("control_mismatch")
    issues = _observe(conn, expected, selected)
    if issues:
        return _blocked(*issues)
    if conn.execute("update billing.pilot_control set enabled=false where enabled").rowcount != 1:
        return _blocked("control_mismatch")
    issues = _observe(conn, expected, ())
    if issues:
        return _blocked(*issues)
    return {"rehearsed": True, "issues": [], "selected": sorted(selected),
            "suspended": sorted(expected.keys() - set(selected))}


def _rehearse(cluster, approved, slots, review):
    if type(cluster) is not Cluster or not cluster.started:
        return _blocked("fixture_required")
    expected, error = _approval(approved)
    if error:
        return _blocked(*error["issues"])
    selected = tuple(slots) if type(slots) in (tuple, list) else ()
    if (not selected or any(type(n) is not int or n not in expected for n in selected)
            or len(selected) != len(set(selected))):
        return _blocked("invalid_selection")
    try:
        # Never reuse a previous preflight. Lock before the first snapshot,
        # reject concurrent writers and keep regular readers outside the trial.
        with cluster.connect() as conn, conn.transaction(force_rollback=True):
            conn.execute("set transaction isolation level repeatable read, read write")
            conn.execute("""
                lock table billing.pilot_control, billing.pilot_seats, auth.users, public.trainers,
                    billing.memberships, billing.entities, billing.mission_postings, billing.series,
                    billing.access_history, billing.documents, billing.actions, billing.archives,
                    billing.pdf_copies, billing.evidence in share row exclusive mode nowait
            """)
            today = _fixture_day(cluster, conn, read_only=False)
            if today is None:
                return _blocked("fixture_required")
            report = _compare(conn, today, expected, review)
            if not report["ready"]:
                return _blocked(*report["issues"])
            return _simulate(conn, expected, selected)
    except psycopg.errors.LockNotAvailable:
        return _blocked("concurrent_change")
    except psycopg.Error:
        return _blocked("check_unavailable")


def rehearse_opening(cluster, approved, plans, *, slots):
    """First opening. Only an explicit subset of approved seats is exercised."""
    return _rehearse(cluster, approved, slots, _plan_review(plans, SeriesPlan, _verify_opening))


def rehearse_reopening(cluster, approved, plans, *, slots):
    """Recheck the independent inventories before the same rollback-only exercise."""
    return _rehearse(cluster, approved, slots, _plan_review(plans, ContinuityPlan, _verify))
