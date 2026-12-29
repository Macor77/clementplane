"""Verify proposed series openings against two independent durable pilot owners."""
from datetime import timedelta

from psycopg import errors
from psycopg.types.json import Jsonb

from cluster import Cluster
from durable_calendar import check as verify_calendar
from durable_self_series import check as verify_self_series


_RPC = "select public.trainer_billing_series(%s,%s)"
_APPROVE = "select trainer_billing.approve_series(%s,%s)"


def _require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def _call(conn, action, payload):
    return conn.execute(_RPC, (action, Jsonb(payload))).fetchone()[0]


def _reject(conn, statement, params, reason):
    try:
        with conn.transaction():
            conn.execute(statement, params)
    except (errors.RaiseException, errors.InsufficientPrivilege) as exc:
        if exc.diag.message_primary != reason:
            raise
    else:
        raise RuntimeError("Missing pilot rejection " + reason)


def _invalid(conn, proposal, patches):
    for patch in patches:
        _reject(conn, _RPC, ("submit", Jsonb({**proposal, **patch})), "BILLING_INVALID_SERIES")


def _stored(conn, issuer):
    return conn.execute("""select revision,submitted_by,plan,last_value,approved_at
        from trainer_billing.series_plans where entity_id=%s""", (issuer,)).fetchone()


def check(pg):
    if type(pg) is not Cluster or not pg.started:
        raise RuntimeError("Disposable pilot cluster required")
    verify_self_series(pg)
    verify_calendar(pg)
    with pg.connect() as conn:
        (owner, issuer), (other, second) = conn.execute("""select user_id,entity_id
            from trainer_billing.pilot_seats join trainer_billing.memberships using(user_id)
            where enabled and permission='owner' order by slot""").fetchall()
        today, = conn.execute("select (now() at time zone 'Europe/Paris')::date").fetchone()
        _require(not conn.execute("""select from pg_proc where pronamespace='trainer_billing'::regnamespace
            and proname='approve_series' and (prosecdef or has_function_privilege('authenticated',oid,'execute')
            or has_function_privilege('trainer_billing_writer',oid,'execute'))""").fetchall(),
                 "Unexpected series approval permission")

    identity, alternate = {"p_entity": str(issuer)}, {"p_entity": str(second)}
    first = dict(alternate, mode="first", prefix="FA-", min_digits=4, expected_next="FA-0001",
                 issuer_confirmed=True, last_reference=None, last_issue_date=None,
                 reconciled=False, previous_stopped=False)
    resume = dict(first, **identity, mode="resume", last_reference="FA-0099", expected_next="FA-0100",
                  last_issue_date=(today - timedelta(days=1)).isoformat(), reconciled=True, previous_stopped=True)

    with pg.connect(role="authenticated", user=owner, aal="aal1") as conn:
        _require(_call(conn, "status", identity) == dict(identity, state="empty"), "Unexpected existing plan")
        _reject(conn, _RPC, ("submit", Jsonb(resume)), "BILLING_SERIES_MFA_REQUIRED")
    with pg.connect(role="authenticated", user=owner) as conn:
        _invalid(conn, resume, [
            {"issuer_confirmed": False}, {"reconciled": False}, {"previous_stopped": False},
            {"approved": True}, {"mode": "first"}, {"last_issue_date": "2025-02-29"},
            {"last_issue_date": (today + timedelta(days=2)).isoformat()}, {"last_issue_date": None},
            {"min_digits": 0}, {"min_digits": 16}, {"min_digits": "4"}, {"prefix": "FA-0"},
            {"last_reference": "FA-099"}, {"last_reference": "FA-00099"}, {"last_reference": "FB-0099"},
            {"last_reference": "FA-0000", "expected_next": "FA-0001"},
            {"last_reference": "FA-999999999999999", "expected_next": "FA-1000000000000000"},
            {"expected_next": "FA-0099"}, {"expected_next": "FA-0101"}, {"expected_next": "FA-100"},
        ])
        _require(_call(conn, "submit", resume) == dict(resume, state="pending"), "Missing resumption request")
    with pg.connect(role="postgres") as conn:
        old, actor, _, counter, approved = _stored(conn, issuer)
        _require(actor == owner and counter == 99 and approved is None, "Premature or incorrect counter")

    # Independent companies can share a prefix. A new series must start at one.
    with pg.connect(role="authenticated", user=other) as conn:
        _require(_call(conn, "status", identity) is None and _call(conn, "submit", resume) is None,
                 "Cross-issuer series access")
        _invalid(conn, first, [{"last_reference": "FA-0001"}, {"last_issue_date": today.isoformat()},
                               {"previous_stopped": True}, {"reconciled": True}, {"expected_next": "FA-0002"}])
        _require(_call(conn, "submit", first) == dict(first, state="pending"), "Missing first series")

    # A growing sequence must never truncate its fifth digit.
    corrected = dict(resume, last_reference="FA-9999", expected_next="FA-10000")
    with pg.connect(role="authenticated", user=owner) as conn:
        _require(_call(conn, "submit", corrected) == dict(corrected, state="pending"), "Rollover lost")
    with pg.connect(role="postgres") as conn:
        pending = _stored(conn, issuer)
        _require(pending[0] != old and pending[3:] == (9999, None), "Stale resumption data")
    with pg.connect(role="authenticated", user=owner) as conn:
        _require(_call(conn, "submit", corrected) == dict(corrected, state="pending"), "Retry lost")
    with pg.connect(role="postgres") as conn:
        _require(_stored(conn, issuer) == pending, "Identical submission changed the request")
        _reject(conn, _APPROVE, (issuer, old), "PILOT_SERIES_CHANGED")
        _reject(conn, _APPROVE, (second, pending[0]), "PILOT_SERIES_CHANGED")
        conn.execute("select trainer_billing.seat_access(1,%s,%s,false)", (owner, issuer))
        _reject(conn, _APPROVE, (issuer, pending[0]), "PILOT_SERIES_OWNER_REQUIRED")
        conn.execute("select trainer_billing.seat_access(1,%s,%s,true)", (owner, issuer))
        conn.execute(_APPROVE, (issuer, pending[0]))
        approved = _stored(conn, issuer)
        _require(approved[:4] == pending[:4] and approved[4] is not None, "Incorrect series approval")
    with pg.connect(role="postgres") as conn:
        conn.execute(_APPROVE, (issuer, pending[0]))
        for statement in ("update trainer_billing.series_plans set approved_at=null where entity_id=%s",
                          "delete from trainer_billing.series_plans where entity_id=%s"):
            _reject(conn, statement, (issuer,), "BILLING_SERIES_LOCKED")
        _require(_stored(conn, issuer) == approved and _stored(conn, second)[3:] == (0, None)
                 and conn.execute("select count(*) from trainer_billing.series_plans").fetchone() == (2,),
                 "Approval replay changed an opening")
    with pg.connect(role="authenticated", user=owner) as conn:
        _reject(conn, _RPC, ("submit", Jsonb(resume)), "BILLING_SERIES_LOCKED")
        _require(_call(conn, "status", identity) == dict(corrected, state="approved"), "Approval lost")
    with pg.connect(role="authenticated", user=other, aal="aal1") as conn:
        _require(_call(conn, "status", alternate) == dict(first, state="pending")
                 and _call(conn, "status", identity) is None, "Wrong series visible")
    print("PASS pilote · première série et reprise, dates, largeur, double facteur et validation sans doublon")
