"""Owner-led opening, isolated from the existing operator and issuance scenarios."""
import json
from uuid import UUID, uuid4

from psycopg import errors
from psycopg.types.json import Jsonb

from cluster import Cluster


def _check(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def _settings(conn, issuer, revision, **changes):
    settings = dict(id=str(issuer), revision=revision, name="Entreprise fictive 1", siren="000000018",
                    address="1 avenue du Test, 75001 Paris", vat_number="FR66000000018",
                    routing_address="000000018", regime="standard", tax_basis="cash", french_services=True,
                    terms="À 30 jours", days=30, reform_group="sme_micro",
                    recovery_notice="Indemnité forfaitaire pour frais de recouvrement de 40 €.",
                    penalty_notice="Pénalités de retard au taux de trois fois le taux d’intérêt légal.",
                    discount_notice="Aucun escompte pour paiement anticipé.",
                    print_identity={"status": "ei", "civil_name": "Alex Exemple",
                                    "siret": "00000001800010", "ape": "85.59A"})
    settings.update(changes)
    args = dict(p_entity=str(issuer), p_document=None, p_command=str(uuid4()), p_kind="settings", p_data=settings)
    conn.execute("select public.trainer_billing('record_action',%s)", (Jsonb(args),))


def check(pg):
    if type(pg) is not Cluster or not pg.started:
        raise RuntimeError("Disposable pilot cluster required")
    with pg.connect() as conn, conn.transaction(force_rollback=True):
        sql = conn.execute
        sql("set local role postgres")
        (owner, trainer, issuer), (other, profile, second) = sql("""select user_id,trainer_id,entity_id
            from trainer_billing.pilot_seats join trainer_billing.memberships using(user_id)
            where enabled and permission='owner' order by slot""").fetchall()
        today, = sql("select (now() at time zone 'Europe/Paris')::date").fetchone()
        revision, = sql("select revision from trainer_billing.entities where id=%s", (issuer,)).fetchone()
        _check(not sql("""select from pg_roles where rolname in
            ('anon','authenticated','service_role','trainer_billing_writer') and
            (has_function_privilege(rolname,'trainer_billing.allow_self_series(integer,uuid,uuid,boolean)','execute')
            or has_table_privilege(rolname,'trainer_billing.live_issuers','insert,update,delete'))""").fetchall(),
               "Caller can authorize own account or enable an issuer directly")

        def allow(enabled=True, seat=(1, owner, trainer)):
            sql("set local role postgres")
            sql("select trainer_billing.allow_self_series(%s,%s,%s,%s)", (*seat, enabled))

        def session(actor=owner, aal="aal2"):
            sql("set local role authenticated")
            sql("select set_config('request.jwt.claims',%s,true)",
                (json.dumps(dict(sub=str(actor), aal=aal)),))

        def rpc(action, payload):
            return sql("select public.trainer_billing_series(%s,%s)", (action, Jsonb(payload))).fetchone()[0]

        def reject(payload, *reasons):
            try:
                with conn.transaction():
                    rpc("activate", payload)
            except (errors.RaiseException, errors.InsufficientPrivilege) as exc:
                if exc.diag.message_primary not in reasons:
                    raise
            else:
                raise RuntimeError("Activation not rejected " + str(reasons))

        def workspace_live(identity):
            return sql("select public.trainer_billing('workspace',%s)", (Jsonb(identity),)).fetchone()[0]["live"]

        def stored():
            sql("set local role postgres")
            return sql("""select entity_id,revision,submitted_by,plan,last_value,approved_at
                from trainer_billing.series_plans order by entity_id""").fetchall()

        identity, alternate = {"p_entity": str(issuer)}, {"p_entity": str(second)}
        first = dict(identity, mode="first", prefix="FA-", min_digits=4, expected_next="FA-0001",
                     issuer_confirmed=True, last_reference=None, last_issue_date=None,
                     reconciled=False, previous_stopped=False)
        resume = dict(first, mode="resume", last_reference="FA-0099", expected_next="FA-0100",
                      last_issue_date=today.isoformat(), reconciled=True, previous_stopped=True)
        create = dict(first, revision=None, settings_revision=revision)
        empty = dict(identity, state="empty")

        # An existing owner and a valid second factor do not constitute permission.
        session()
        _check(rpc("status", identity) == empty, "Unexpected self-service at installation")
        reject(create, "BILLING_SERIES_UNAVAILABLE")
        allow()
        session()
        incomplete = rpc("status", identity)
        _check(incomplete["can_activate"] and incomplete["revision"] is None
               and incomplete["settings_revision"] == revision and "payment" in incomplete["setup_issues"],
               "Missing setup guidance")
        _check(not workspace_live(identity), "Permission activated invoices before confirmation")
        reject(create, "BILLING_SETTINGS_INCOMPLETE")
        with conn.transaction(force_rollback=True):
            _settings(conn, issuer, revision, reform_group="large_eti")
            _check("platform" in rpc("status", identity)["setup_issues"], "Missing platform warning")
            reject(dict(create, settings_revision=revision + 1), "BILLING_PLATFORM_REQUIRED")
        _settings(conn, issuer, revision)
        reject(create, "BILLING_SERIES_CHANGED")
        metadata = dict(can_activate=True, settings_revision=revision + 1, setup_issues=[])
        _check(rpc("status", identity) == dict(empty, revision=None, **metadata), "Missing opt-in")
        create["settings_revision"] = revision + 1
        restart = dict(resume, revision=None, settings_revision=revision + 1)
        session(other)
        _check(rpc("status", identity) is None and rpc("activate", create) is None, "Cross-company opening")
        reject(dict(create, **alternate), "BILLING_SERIES_UNAVAILABLE")
        session(aal="aal1")
        reject(create, "BILLING_SERIES_MFA_REQUIRED")
        session()
        reject(dict(first, settings_revision=revision + 1), "BILLING_INVALID_SERIES")
        reject(dict(first, revision=None), "BILLING_INVALID_SERIES")
        for patch in ({"issuer_confirmed": False}, {"live": True}, {"expected_next": "FA-0002"}):
            reject(dict(create, **patch), "BILLING_INVALID_SERIES")
        for patch in ({"previous_stopped": False}, {"reconciled": False}, {"expected_next": "FA-0099"}):
            reject(dict(restart, **patch), "BILLING_INVALID_SERIES")
        _check(not stored(), "Rejected activation left a numbering plan")

        with conn.transaction(force_rollback=True):
            sql("update trainer_billing.memberships set permission='editor' where user_id=%s", (owner,))
            session()
            _check(rpc("activate", create) is None, "Editor activated issuance")
        with conn.transaction(force_rollback=True):
            sql("select trainer_billing.seat_access(1,%s,%s,false)", (owner, issuer))
            session()
            _check(rpc("activate", create) is None, "Suspended owner activated issuance")

        with conn.transaction(force_rollback=True):
            session()
            expected = dict(first, state="approved", live=True)
            _check(rpc("activate", create) == expected and workspace_live(identity), "First opening failed")
            row, = stored()
            _check(row[0] == issuer and row[2] == owner and row[4] == 0 and row[5], "Premature numbering")
            session()
            _check(rpc("activate", create) == expected, "Lost response cannot be retried")
            reject(restart, "BILLING_SERIES_LOCKED")
            _check(stored() == [row], "Repeated activation changed the series")
            sql("delete from trainer_billing.live_issuers where entity_id=%s", (issuer,))
            session()
            reject(create, "BILLING_SERIES_UNAVAILABLE", "BILLING_SERIES_LOCKED")
            _check(not workspace_live(identity), "Replay re-enabled suspended issuance")

        with conn.transaction(force_rollback=True):
            session()
            number = dict(restart, prefix="", last_reference="0042", expected_next="0043")
            result = rpc("activate", number)
            _check(result["state"] == "approved" and result["live"] and result["expected_next"] == "0043"
                   and stored()[0][4] == 42, "Numeric-only series lost its leading zeroes")

        # Existing proposals can be taken over only at the revision the owner saw.
        allow(False)
        session()
        _check(rpc("submit", first) == dict(first, state="pending"), "Missing compatibility path")
        allow()
        session()
        pending = rpc("status", identity)
        _check(pending == dict(first, revision=str(UUID(pending["revision"])), state="pending", **metadata),
               "Pending proposal not identified")
        reject(create, "BILLING_SERIES_CHANGED")
        allow(False)
        session()
        reject(dict(create, revision=pending["revision"]), "BILLING_SERIES_UNAVAILABLE")
        rpc("submit", resume)
        allow()
        session()
        reject(dict(create, revision=pending["revision"]), "BILLING_SERIES_CHANGED")
        current = rpc("status", identity)
        _check(current["revision"] != pending["revision"], "Changed proposal kept its revision")
        confirmation = dict(restart, revision=current["revision"])
        _check(rpc("activate", confirmation) == dict(resume, state="approved", live=True), "Resumption failed")
        _check(rpc("status", identity) == dict(resume, state="approved"), "Approval not durable")
        session(other)
        _check(not workspace_live(alternate), "Other issuer was enabled")
        row, = stored()
        _check(row[0] == issuer and row[2] == owner and row[4] == 99 and row[5], "Wrong opening counter")
        _check(sql("select entity_id from trainer_billing.live_issuers").fetchall() == [(issuer,)]
               and not sql("select from trainer_billing.issue_tickets").fetchall()
               and not sql("select from trainer_billing.issued_records").fetchall(),
               "Opening created a document or enabled another issuer")
    print("PASS pilote · numérotation autonome, habilitation, reprise, rejeu et suspension sans émission")
