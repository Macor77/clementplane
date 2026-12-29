"""Verify calendar-aware references in a disposable pilot without changing its ledger."""
import json
from datetime import timedelta

from psycopg import errors
from psycopg.types.json import Jsonb

from cluster import Cluster
from durable_self_series import _check, _settings


def _references(sql):
    # Use fixed dates to cover New Year without changing the database clock.
    def expect(plan, issue_day, previous, previous_day, expected):
        actual, = sql("select trainer_billing.series_reference(%s,%s,%s,%s)",
                      (Jsonb(plan), issue_day, previous, previous_day)).fetchone()
        _check(actual == expected, f"Expected {expected}, received {actual}")

    december, january = "2026-12-31", "2027-01-01"
    annual = dict(mode="resume", prefix="FA", min_digits=1, expected_next="FA2026-262",
                  issuer_confirmed=True, last_reference="FA2026-261", last_issue_date=december,
                  reconciled=True, previous_stopped=True, period="year", separator="-",
                  reset_year=True, opening_day=december)
    expect(annual, december, "FA2026-261", december, "FA2026-262")
    expect(annual, january, "FA2026-261", december, "FA2027-1")
    expect(annual, january, "FA2027-1", january, "FA2027-2")
    expect(annual, "2027-03-15", "FA2027-999", january, "FA2027-1000")
    expect(annual, "2029-03-15", "FA2027-1000", "2027-03-15", "FA2029-1")
    expect(dict(annual, reset_year=False), january, "FA2026-261", december, "FA2027-262")
    padded = dict(annual, prefix="FA-", min_digits=3, last_reference="FA-2026-261",
                  expected_next="FA-2026-262")
    expect(padded, january, "FA-2026-261", december, "FA-2027-001")
    expect(padded, january, "FA-2027-001", january, "FA-2027-002")
    monthly = dict(annual, period="month", prefix="", min_digits=4,
                   last_reference="2026-12-0261", expected_next="2026-12-0262")
    expect(monthly, january, "2026-12-0261", december, "2027-01-0001")
    expect(monthly, "2027-02-01", "2027-01-0001", january, "2027-02-0002")
    expect(dict(monthly, reset_year=False), january, "2026-12-0261", december, "2027-01-0262")
    first = dict(monthly, mode="first", separator="/", last_reference=None, last_issue_date=None,
                 reconciled=False, previous_stopped=False, expected_next="2026/12/0001")
    expect(first, january, None, None, "2027/01/0001")

    # A previously approved literal prefix never acquires a calendar rule.
    for prefix, suffix in (("FA2026-", "261"), ("FA-", "0261"), ("", "0261")):
        fixed = dict(mode="resume", prefix=prefix, min_digits=len(suffix), issuer_confirmed=True,
                     last_reference=prefix + suffix, last_issue_date=december, previous_stopped=True,
                     reconciled=True, expected_next=prefix + "262".zfill(len(suffix)))
        value, = sql("select trainer_billing.series_opening(%s,%s)", (Jsonb(fixed), january)).fetchone()
        _check(value == 261, "Existing literal prefix was reinterpreted")

    # The internal order stays continuous even when the displayed counter restarts.
    for plan, counter in (
        (annual, 261), (monthly, 261), (first, 0),
        (dict(annual, opening_day=january, expected_next="FA2027-1"), 261),
        (dict(annual, last_reference="FA2026-0261", expected_next="FA2026-0262"), 261),
        (dict(annual, min_digits=4), 261),
    ):
        value, = sql("select trainer_billing.series_opening(%s,%s)",
                     (Jsonb(plan), plan["opening_day"])).fetchone()
        _check(value == counter, "Calendar format changed the opening counter")


def check(pg):
    if type(pg) is not Cluster or not pg.started:
        raise RuntimeError("Disposable pilot cluster required")
    with pg.connect() as conn, conn.transaction(force_rollback=True):
        sql = conn.execute
        sql("set local role postgres")
        _check(not sql("""select from pg_roles where rolname in ('anon','authenticated','service_role')
            and has_function_privilege(rolname,'trainer_billing.series_reference(jsonb,date,text,date)',
                                       'execute')""").fetchall(), "Direct access to reference calculation")
        _references(sql)
        owner, trainer, issuer, revision = sql("""select s.user_id,s.trainer_id,m.entity_id,e.revision
            from trainer_billing.pilot_seats s join trainer_billing.memberships m using(user_id)
            join trainer_billing.entities e on e.id=m.entity_id where s.slot=1""").fetchone()
        sql("select trainer_billing.allow_self_series(1,%s,%s,true)", (owner, trainer))
        sql("set local role authenticated")
        sql("select set_config('request.jwt.claims',%s,true)",
            (json.dumps(dict(sub=str(owner), aal="aal2")),))
        _settings(conn, issuer, revision, regime="training_exempt", training_certificate=True)

        def rpc(action, payload):
            return sql("select public.trainer_billing_series(%s,%s)", (action, Jsonb(payload))).fetchone()[0]

        def reject(payload, reason="BILLING_INVALID_SERIES"):
            try:
                with conn.transaction():
                    rpc("activate", payload)
            except errors.RaiseException as exc:
                if exc.diag.message_primary != reason:
                    raise
            else:
                raise RuntimeError("Missing calendar rejection " + reason)

        today, = sql("select (statement_timestamp() at time zone 'Europe/Paris')::date").fetchone()
        year, previous = today.year, today.year - 1
        identity = dict(p_entity=str(issuer))
        resume = dict(identity, revision=None, settings_revision=revision + 1,
                      mode="resume", prefix="FA", min_digits=1, period="year", separator="-",
                      reset_year=True, opening_day=today.isoformat(), issuer_confirmed=True,
                      reconciled=True, previous_stopped=True, last_issue_date=f"{previous}-12-31",
                      last_reference=f"FA{previous}-261", expected_next=f"FA{year}-1")
        for key in ("period", "separator", "reset_year", "opening_day"):
            reject({k: v for k, v in resume.items() if k != key})
        for patch in (
            {"period": "week"}, {"period": None}, {"separator": "."}, {"separator": ""},
            {"reset_year": "true"}, {"reset_year": None}, {"reset_year": False}, {"reset_month": True},
            {"opening_day": (today + timedelta(days=1)).isoformat()},
            {"opening_day": (today - timedelta(days=1)).isoformat()},
            {"last_reference": f"FA{previous - 1}-261"}, {"last_reference": f"FA{previous}-0"},
            {"last_reference": f"FA{previous}/261"}, {"expected_next": f"FA{year}-001"},
            {"period": "month", "last_reference": f"FA{previous}-11-261",
             "expected_next": f"FA{year}-{today.month:02}-1"},
            {"reset_year": False, "last_reference": f"FA{previous}-0261",
             "expected_next": f"FA{year}-0262"},
            {"prefix": "F" * 20, "last_reference": "F" * 20 + f"{previous}-261",
             "expected_next": "F" * 20 + f"{year}-1"},
        ):
            reject(dict(resume, **patch))
        _check(rpc("status", identity)["state"] == "empty", "Invalid activation left a plan")

        with conn.transaction(force_rollback=True):
            new = dict(resume, mode="first", period="month", separator="/", prefix="", min_digits=4,
                       last_reference=None, last_issue_date=None, reconciled=False, previous_stopped=False,
                       expected_next=f"{year}/{today.month:02}/0001")
            _check(rpc("activate", new)["live"], "First calendar series unavailable")
        confirmed = rpc("activate", resume)
        _check(confirmed["live"] and confirmed["state"] == "approved"
               and rpc("activate", resume) == confirmed, "Calendar activation retry failed")
        reject(dict(resume, reset_year=False, expected_next=f"FA{year}-262"), "BILLING_SERIES_LOCKED")
        status = rpc("status", identity)
        _check(status["state"] == "approved" and all(status.get(k) == resume[k] for k in
               ("period", "separator", "reset_year", "opening_day", "last_reference", "expected_next")),
               "Frozen calendar rule changed")
        sql("set local role postgres")
        _check(sql("select last_value from trainer_billing.series_plans where entity_id=%s", (issuer,)
                   ).fetchone() == (261,) and not sql("select from trainer_billing.issued_records").fetchall(),
               "A preview or activation consumed a number")
    print("PASS pilote · année et mois, reprise annuelle ou continue, largeur, activation et gel")
