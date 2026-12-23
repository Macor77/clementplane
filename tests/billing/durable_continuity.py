"""Rehearse recovery and wider access on a second disposable PostgreSQL server."""
from uuid import uuid4

from psycopg import errors, sql

from cluster import Cluster


def _inventory(pg, added=()):
    """Include every pilot table, even events, withdrawn drafts and future additions."""
    if type(pg) is not Cluster or not pg.started:
        raise RuntimeError("Disposable pilot cluster required")
    with pg.connect() as conn:
        conn.execute("set transaction isolation level repeatable read, read only")
        conn.execute("set local time zone 'UTC'")
        if not conn.execute("""select current_setting('data_directory')=%s and current_user='fixture_owner'
            and inet_server_addr()=inet '127.0.0.1' and inet_server_port()=%s""",
                            (str(pg.base / "data"), pg.port)).fetchone()[0]:
            raise RuntimeError("Unexpected pilot server")
        tables = conn.execute("""select relname from pg_class where relnamespace='trainer_billing'::regnamespace
                                 and relkind in ('r','p')""").fetchall()
        # Exempt only the exact new identities, never a document or customer.
        omit = {"pilot_seats": ("user_id", 0), "memberships": ("user_id", 0), "entities": ("id", 2)}
        result = {}
        for (table,) in tables:
            clause, params = sql.SQL(""), ()
            if added and table in omit:
                column, index = omit[table]
                clause = sql.SQL("where {} <> all(%s::uuid[])").format(sql.Identifier(column))
                params = ([entry[index] for entry in added],)
            rows = conn.execute(sql.SQL("""
                select sha256(convert_to(to_jsonb(t)::text,'UTF8'))
                from only {} as t {} order by 1
            """).format(sql.Identifier("trainer_billing", table), clause), params)
            result[table] = rows.fetchall()
        if not all(result.get(name) for name in ("customers", "events", "documents", "memberships",
                                                 "series_plans", "draft_sources", "issued_records",
                                                 "organization_views", "settlements")):
            raise RuntimeError("Pilot ledger must already contain a saved draft")
        return result


def _views(pg, owners):
    """Read as each authenticated trainer, including a direct cross-company request."""
    result = []
    draft_id = customer_id = None
    with pg.connect() as operator:
        org, = operator.execute("select organization_id from trainer_billing.organization_views").fetchone()
    for index, (user, trainer, issuer) in enumerate(owners):
        with pg.connect(role="authenticated", user=user, aal="aal1") as conn:
            grants = conn.execute("select * from public.trainer_billing_access()").fetchall()
            if grants != [(user, trainer, issuer, "owner")]:
                raise RuntimeError("Restored pilot access mismatch")
            workspace, = conn.execute("""select public.trainer_billing('workspace',
                jsonb_build_object('p_entity',%s::uuid))""", (issuer,)).fetchone()
            panel, = conn.execute("select public.trainer_billing_organization(%s,true)", (org,)).fetchone()
            if index == 0:
                if not panel or panel["issued"] != workspace["issued"]:
                    raise RuntimeError("The two restored profiles disagree on invoice or balance")
                (draft,), (client,) = workspace["documents"], workspace["customers"]
                draft_id, customer_id = draft["id"], client["id"]
                if [r["id"] for r in panel["drafts"]] != [draft_id]:
                    raise RuntimeError("Lost or duplicated OF draft")
                if draft["customer_id"] != customer_id or draft["entity_id"] != str(issuer):
                    raise RuntimeError("Missing pilot reference")
                issued, = workspace["issued"]
                if issued["remaining"] != 472 or issued["number"] != "FA-10000":
                    raise RuntimeError("Missing pilot invoice or payments")
            elif panel is not None or workspace["documents"] or workspace["customers"] or workspace["issued"]:
                raise RuntimeError("Unexpected pilot records for another owner")
            try:
                with conn.transaction():
                    record, = conn.execute("""select public.trainer_billing('document',
                        jsonb_build_object('p_entity',%s::uuid,'p_document',%s::uuid))""",
                                           (owners[0][2], draft_id)).fetchone()
            except errors.InsufficientPrivilege as exc:
                if index == 0 or exc.diag.message_primary != "BILLING_ACCESS_DENIED":
                    raise
                record = None
            else:
                if index != 0 or not record or record["customer_id"] != customer_id:
                    raise RuntimeError("Restored document access mismatch")
            result.append((workspace, record))
    return result


def _extend(copy):
    """Model a sixth entitlement in the disposable copy, without relaxing the package."""
    additions = []
    with copy.connect(role="postgres") as conn:
        # Only the copy's capacity changes. Keep the 1–5 operator function intact
        # by relocating a new, still disabled seat before assigning the fifth.
        conn.execute("""alter table trainer_billing.pilot_seats drop constraint pilot_seats_slot_check,
                        add check(slot between 1 and 6)""")
        for slot, siren in ((3, "000000521"), (4, "000000539"), (6, "000000554"), (5, "000000547")):
            user, trainer = uuid4(), uuid4()
            conn.execute("insert into auth.users(id,raw_user_meta_data,email_confirmed_at) values (%s,'{}',now())",
                         (user,))
            conn.execute("insert into public.trainers(id,user_id,prenom,nom) values (%s,%s,'Test','Exemple')",
                         (trainer, user))
            issuer, = conn.execute("""select trainer_billing.stage_owner(%s,%s,%s,%s,
                'Nouvel émetteur fictif','Rue du test')""", (min(5, slot), user, trainer, siren)).fetchone()
            if slot == 6:
                conn.execute("""update trainer_billing.pilot_seats set slot=6
                                where slot=5 and user_id=%s and not enabled""", (user,))
            conn.execute("select trainer_billing.seat_access(%s,%s,%s,true)", (slot, user, issuer))
            additions.append((user, trainer, issuer))
    return additions


def check(pg):
    from test_account_recovery import TRANSIENT
    from test_replay import restore_snapshot, snapshot

    baseline = _inventory(pg)
    with pg.connect() as conn:
        owners = conn.execute("""select user_id,trainer_id,entity_id from trainer_billing.pilot_seats
            join trainer_billing.memberships using(user_id) where enabled order by slot""").fetchall()
    if len(owners) != 2:
        raise RuntimeError("Expected the two original pilot owners")
    before = _views(pg, owners)
    copy = Cluster()
    try:
        copy.start()
        with copy.connect() as conn:
            conn.execute("create role trainer_billing_writer nologin noinherit nobypassrls")
        restore_snapshot(copy, snapshot(pg, *TRANSIENT))
        if _inventory(copy) != baseline or _views(copy, owners) != before:
            raise RuntimeError("Pilot restoration changed data or permissions")
        added = _extend(copy)
        if _inventory(copy, added) != baseline or _views(copy, owners + added)[:2] != before:
            raise RuntimeError("Expanded access changed the original ledger")
    finally:
        copy.close()
    if _inventory(pg) != baseline:
        raise RuntimeError("Unexpected change to the original pilot")
    print("PASS pilote · restauration sur un second serveur puis six accès isolés, originaux, numéros et soldes identiques")
