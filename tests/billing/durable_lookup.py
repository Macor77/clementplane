"""Exercise the directory contract in disposable transactions, without any network calls."""
import json
from uuid import uuid4

from psycopg import errors
from psycopg.types.json import Jsonb

from cluster import Cluster


def _check(ok, message):
    if not ok:
        raise RuntimeError(message)


def check(pg):
    if type(pg) is not Cluster or not pg.started:
        raise RuntimeError("Disposable pilot cluster required")
    with pg.connect() as conn, conn.transaction(force_rollback=True):
        sql = conn.execute
        sql("set local role postgres")
        user, trainer = sql("select user_id,trainer_id from trainer_billing.setup_requests where slot=1").fetchone()
        other, issuer = sql("""select s.user_id,m.entity_id from trainer_billing.pilot_seats s
            join trainer_billing.memberships m using(user_id) where slot=2""").fetchone()
        actor = dict(account_id=str(user), trainer_id=str(trainer))
        claim = dict(actor, siren="000000018", legal_name="Entreprise fictive", address="1 rue du Test, 75001 Paris")
        _check(not sql("""select from pg_proc where oid in ('public.trainer_billing_lookup(text,jsonb)'::regprocedure,
            'trainer_billing.verify_authority(integer,uuid,uuid,text,uuid)'::regprocedure)
            and (has_function_privilege('authenticated',oid,'execute') or has_function_privilege('anon',oid,'execute')
            or has_function_privilege('trainer_billing_writer',oid,'execute')
            or (proname='verify_authority' and has_function_privilege('service_role',oid,'execute')))""").fetchall(),
               "Public directory write or self-verification")
        _check(not sql("select lookup_enabled from trainer_billing.pilot_control").fetchone()[0],
               "Registry enabled at installation")
        sql("update trainer_billing.pilot_control set lookup_enabled=true,notifications_enabled=true")

        def as_user():
            sql("set local role authenticated")
            sql("select set_config('request.jwt.claims',%s,true)", (json.dumps(dict(sub=str(user), aal="aal1")),))

        def authorize(siren=claim["siren"], revision=None):
            sql("set local role postgres")
            sql("select trainer_billing.verify_authority(1,%s,%s,%s,%s)", (user, trainer, siren, revision))

        def lookup(action, payload):
            sql("set local role service_role")
            return sql("select public.trainer_billing_lookup(%s,%s)", (action, Jsonb(payload))).fetchone()[0]

        def search(status="active", siren=claim["siren"]):
            query = dict(actor, siren=siren)
            ticket = lookup("begin", query)
            data = dict(legal_name=claim["legal_name"], address=claim["address"], ape="85.59A",
                        siret=siren + ("00013" if siren == "000000026" else "00010"), legal_category="5710")
            if status != "active":
                data = dict.fromkeys(data, "")
            result = lookup("finish", dict(query, ticket=ticket["ticket"], status=status, **data))
            _check(result and result == dict(data, siren=siren, status=status, lookup_id=result["lookup_id"]),
                   "Unexpected directory reply")
            return dict(claim, siren=siren, lookup_id=result["lookup_id"])

        def submit(payload, expected_error=None):
            as_user()
            try:
                with conn.transaction():
                    result = sql("select public.trainer_billing_enrollment('submit',%s)", (Jsonb(payload),)).fetchone()[0]
            except errors.RaiseException as exc:
                if not expected_error or exc.diag.message_primary != expected_error:
                    raise
                return
            _check(not expected_error, "Missing rejection " + str(expected_error))
            return result

        def pending(payload):
            response = submit(payload)
            _check(response["state"] == "pending" and not response.get("reason_code") and
                   not ({"entity_id", "permission", "verified", "duplicate"} & response.keys()) and
                   not sql("select from public.trainer_billing_access()").fetchall(), "Unexpected access or disclosure")
            return response["revision"]

        with conn.transaction(force_rollback=True):
            query = dict(actor, siren=claim["siren"])
            _check(lookup("begin", dict(query, account_id=str(other))) is None, "Lookup for another profile")
            _check(lookup("begin", dict(query, siren="000000019")) is None, "Invalid SIREN queried")
            for _ in range(6):
                _check(lookup("begin", query), "Unexpected rate limit")
            sql("set local role postgres")
            sql("update trainer_billing.registry_checks set started_at=clock_timestamp()")
            _check(lookup("begin", query) is None, "Global rate limit bypassed")
            sql("set local role postgres")
            sql("update trainer_billing.registry_checks set started_at=started_at-interval '2 seconds'")
            for _ in range(4):
                _check(lookup("begin", query), "Unexpected rate limit")
            _check(lookup("begin", query) is None, "Per-request rate limit bypassed")

        with conn.transaction(force_rollback=True):
            pending(search())  # The public directory alone is never proof of authority.
        with conn.transaction(force_rollback=True):
            authorize()
            pending(dict(search(), address="Adresse modifiée"))
        with conn.transaction(force_rollback=True):
            authorize("000000026")
            pending(search(siren="000000026"))
        with conn.transaction(force_rollback=True):
            authorize()
            sql("update trainer_billing.setup_requests set verified_until=now()-interval '1 minute' where slot=1")
            pending(search())
        with conn.transaction(force_rollback=True):
            authorize()
            authorize(None)
            pending(search())
        with conn.transaction(force_rollback=True):
            authorize()
            sql("""update trainer_billing.setup_requests set
                verified_account=sha256(convert_to('previous@example.invalid','UTF8')) where slot=1""")
            pending(search())
        for status in ("manual", "unavailable"):
            with conn.transaction(force_rollback=True):
                authorize()
                pending(search(status))
        with conn.transaction(force_rollback=True):
            authorize()
            submit(search("closed"), "BILLING_COMPANY_CLOSED")
            submit(claim, "BILLING_COMPANY_CLOSED")  # Removing the lookup reference cannot hide a closure.
        with conn.transaction(force_rollback=True):
            authorize()
            stale = search()
            valid = search()
            submit(stale, "BILLING_LOOKUP_CHANGED")
            submit(dict(valid, status="active"), "BILLING_INVALID_SETUP")
            submit(dict(valid, account_id=str(other)), "BILLING_INVALID_SETUP")
            submit(dict(valid, lookup_id=str(uuid4())), "BILLING_LOOKUP_CHANGED")
            _check(not sql("select from public.trainer_billing_access()").fetchall(), "Forged activation")

        with conn.transaction(force_rollback=True):
            authorize()
            sql("select trainer_billing.allow_self_series(1,%s,%s,true)", (user, trainer))
            created = submit(search())
            _check(created["state"] == "activated", "First submission requires a second visit")
            state, = sql("select public.trainer_billing_series('status',%s)",
                         (Jsonb({"p_entity": created["entity_id"]}),)).fetchone()
            _check(state.get("can_activate") and state["setup_issues"] and not state.get("live"),
                   "Missing owner setup or premature live access")
            sql("set local role service_role")
            notice, = sql("select public.trainer_billing_notice('take','{}')").fetchone()
            _check(notice["outcome"] == "approved" and notice["reason_code"] == "self_series",
                   "Incorrect activation instructions")

        # An existing declaration with a typo must be correctable without a second invitation.
        old = pending(dict(claim, address="1 rue du Tset, 75001 Paris"))
        authorize(revision=old)
        confirmed = dict(search(), revision=old)
        result = submit(confirmed)
        _check(result["state"] == "activated" and result["entity_id"] != str(issuer) and
               result["permission"] == "owner" and all(result[k] == v for k, v in actor.items()), "Wrong owner")
        grants = sql("select * from public.trainer_billing_access()").fetchall()
        _check(len(grants) == 1 and str(grants[0][2]) == result["entity_id"], "Missing immediate grant")
        workspace, = sql("select public.trainer_billing('workspace',%s)",
                         (Jsonb({"p_entity": result["entity_id"]}),)).fetchone()
        identity = workspace["settings"]["print_identity"]
        _check(workspace["settings"]["address"] == claim["address"] and
               identity["siret"] == "00000001800010" and identity["ape"] == "85.59A" and
               not any(workspace[k] for k in ("live", "documents", "customers", "issued")), "Unexpected workspace")
        _check(submit(confirmed) is None, "Activation replayed")
        sql("set local role postgres")
        _check(sql("select outcome from trainer_billing.access_notices where status='pending'").fetchall()
               == [("approved",)], "Missing or duplicate activation notice")
        _check(not sql("select from trainer_billing.live_issuers").fetchall() and
               not sql("select from trainer_billing.series_plans").fetchall(), "Unintended issuance")
    print("PASS pilote · annuaire, habilitation, accès immédiat aux seuls brouillons et contrôle des exceptions")
