"""Grow an active pilot without replacing any existing ledger."""
from dataclasses import replace
from datetime import timedelta
import json
import unittest
from unittest.mock import patch
from uuid import UUID, uuid4

import psycopg
from psycopg.types.json import Jsonb

from cluster import Cluster
import pilot_continuity
from pilot_admission import admit_owner
from pilot_continuity import ArchiveLine, ContinuityPlan, EvidenceLine, check_continuity
from pilot_readiness import check_readiness
from pilot_rehearsal import rehearse_opening, rehearse_reopening
from pilot_roster import Seat, check_roster
from pilot_series import SeriesPlan, initialize_series
from services.billing import pdf_worker
from services.billing.fixture_vault import verify_export


class PilotLedger:
    """Same issuer fixtures on the minimal SQL and full Auth rehearsals."""
    def initialize_pilot(self, pg):
        self.pg = pg
        with self.pg.connect() as conn:
            conn.execute("insert into billing.pilot_control default values")
            self.day = conn.execute("select (now() at time zone 'Europe/Paris')::date").fetchone()[0]
        # The same public-facing numbers and internal keys are valid in different
        # companies. Every read, write and retry must include the issuer.
        self.client, self.invoice, self.draft = uuid4(), uuid4(), uuid4()
        self.payment, self.confirm = uuid4(), uuid4()
        self.seats, self.plans = [], []

    def create_profile(self, conn, slot):
        user, trainer = uuid4(), uuid4()
        conn.execute("insert into auth.users values (%s)", (user,))
        conn.execute("insert into public.trainers values (%s,%s)", (trainer, user))
        return user, trainer

    def prepare_owner(self, slot, *, initialize=True):
        entity = uuid4()
        plan = SeriesPlan(entity, str(slot).zfill(9), "first", "QA-", 4, "QA-0001", True)
        with self.pg.connect() as conn:
            user, trainer = self.create_profile(conn, slot)
            seat = Seat(slot, user, trainer, ((entity, "owner"),))
            conn.execute("""insert into billing.entities
                (id,kind,siren,legal_name,address,default_terms,print_identity,vat_number,
                 recovery_notice,discount_notice,penalty_notice)
                values (%s,'trainer',%s,'Atelier test','Rue test','30 jours',
                  '{"status":"ei","civil_name":"Alice Exemple"}',%s,
                  'Indemnité de 40 €','Sans escompte','Taux BCE majoré de 10 points')""",
                         (entity, plan.siren, "FR00" + plan.siren))
            conn.execute("insert into billing.memberships values (%s,'trainer',%s,'owner')",
                         (entity, seat.account))
            conn.execute("insert into billing.customers values (%s,%s,'Client fictif','Rue test',null,null)",
                         (entity, self.client))
            conn.execute("insert into billing.pilot_seats(slot,user_id) values (%s,%s)", (slot, seat.account))
        self.seats.append(seat)
        self.plans.append(plan)
        if initialize:
            self.assertEqual(initialize_series(self.pg, plan)["status"], "initialized")

    def set_seats(self, enabled, *slots):
        with self.pg.connect() as conn:
            count = conn.execute("update billing.pilot_seats set enabled=%s where slot=any(%s)",
                                 (enabled, list(slots))).rowcount
            self.assertEqual(count, len(slots))

    def set_control(self, enabled):
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("update billing.pilot_control set enabled=%s", (enabled,)).rowcount, 1)

    def pay(self, conn, slot):
        data = {"amount": str(slot * 10), "method": "transfer", "date": str(self.day),
                "expected_remaining": 120 * slot}
        return conn.execute("select billing_api.record_action(%s,%s,%s,'payment',%s)",
                            (self.plans[slot - 1].entity, self.invoice, self.payment, Jsonb(data))).fetchone()[0]

    def issue_next(self, conn, slot):
        return conn.execute("select billing_api.issue_simulation(%s,%s,%s,1)",
                            (self.plans[slot - 1].entity, self.draft, self.confirm)).fetchone()[0]

    def populate(self, slot):
        seat, plan = self.seats[slot - 1], self.plans[slot - 1]
        with self.pg.connect(role="authenticated", user=seat.account) as conn:
            self.assertEqual(conn.execute("select * from billing_api.invoice_list").fetchall(), [])
            for doc, label in ((self.invoice, "Formation"), (self.draft, "Complément")):
                content = {"service_date": str(self.day), "due_date": str(self.day + timedelta(days=30)),
                           "lines": [{"label": f"{label} {slot}", "unit": "jour", "quantity": "1",
                                      "unit_price": str(100 * slot), "regime": "standard", "vat_rate": "20"}]}
                conn.execute("select billing_api.save_draft(%s,%s,%s,0,%s,'invoice',null,%s)",
                             (plan.entity, doc, uuid4(), self.client, Jsonb(content)))
            result = conn.execute("select billing_api.issue_simulation(%s,%s,%s,1)",
                                  (plan.entity, self.invoice, uuid4())).fetchone()[0]
            self.assertEqual(result["number"], plan.expected_next)
            self.assertEqual(self.pay(conn, slot), self.payment)

    def ledger(self, slot):
        """Unfiltered API lists must return exactly this account's records."""
        seat, entity = self.seats[slot - 1], self.plans[slot - 1].entity
        with self.pg.connect(role="authenticated", user=seat.account) as conn:
            self.assertEqual(conn.execute("""select account_id,trainer_id,entity_id,permission
                                            from billing_api.pilot_access""").fetchall(),
                             [(seat.account, seat.trainer, entity, "owner")])
            self.assertCountEqual(conn.execute("select entity_id,id,status,number from billing_api.invoice_list").fetchall(),
                                  [(entity, self.invoice, "issued", "QA-0001"), (entity, self.draft, "draft", None)])
            self.assertEqual(conn.execute("select entity_id,id,gross,paid,remaining from billing_api.balances").fetchall(),
                             [(entity, self.invoice, 120 * slot, 10 * slot, 110 * slot)])
            history = conn.execute("select entity_id,id,document_id,kind,at,data from billing_api.history").fetchall()
            self.assertEqual([row[:4] for row in history], [(entity, self.payment, self.invoice, "payment")])
            preview = conn.execute("select billing_api.series_preview(%s)", (entity,)).fetchone()[0]
            self.assertEqual(preview["next_number"], "QA-0002")
            docs = conn.execute("select billing_api.document(%s,%s),billing_api.document(%s,%s)",
                                (entity, self.invoice, entity, self.draft)).fetchone()
            self.assertEqual(docs[1]["content"]["lines"][0]["label"], f"Complément {slot}")
            for rank, other in enumerate(self.plans, 1):
                if other.entity != entity:
                    self.deny_commands(conn, rank)
        with self.pg.connect() as operator:
            archive, = operator.execute("select content,sha256 from billing.archives where entity_id=%s",
                                        (entity,)).fetchall()
        return docs, archive, preview, history

    def deny_commands(self, conn, slot):
        entity = self.plans[slot - 1].entity
        self.assertEqual(conn.execute("select billing_api.document(%s,%s),billing_api.document(%s,%s)",
                                      (entity, self.invoice, entity, self.draft)).fetchone(), (None, None))
        # Neither an already-processed request nor a fresh issuance may succeed.
        for command in (self.pay, self.issue_next):
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), conn.transaction():
                command(conn, slot)

    def record_inventory(self, slot, expected_next):
        # Before the interruption, keep a separate, validated owner export.
        # This write to the export log is outside the read-only review.
        opening = self.plans[slot - 1]
        with self.pg.connect(role="authenticated", user=self.seats[slot - 1].account) as conn:
            # Derive the reference from the one owner export, never by
            # querying the live tables again or decoding numbers as floats.
            bundle, drafts, actions, metadata = conn.execute("""
                with src as materialized (select billing_api.export_entity(%s) as bundle)
                select bundle,
                       array(select encode(sha256(convert_to(d::text,'UTF8')),'hex')
                             from jsonb_array_elements(bundle->'documents') as docs(d)
                             where d->>'status'='draft' order by (d->>'id')::uuid),
                       array(select encode(sha256(convert_to(a::text,'UTF8')),'hex')
                             from jsonb_array_elements(bundle->'actions') as history(a)
                             order by (a->>'id')::uuid),
                       array(select encode(sha256(convert_to(
                               jsonb_build_array(e->'name',e->'kind',e->'at')::text,'UTF8')),'hex')
                             from jsonb_array_elements(bundle->'evidence') as files(e)
                             order by (e->>'id')::uuid)
                from src
            """, (opening.entity,)).fetchone()
        hashes = verify_export(bundle, opening.entity)
        digests = bundle["recovery_index"]["archives"]
        issued = [d for d in bundle["documents"] if d["status"] == "issued"]
        lines = tuple(ArchiveLine(UUID(d["id"]), d["number"], digests[d["id"]],
                                  hashes.get(("pdf_copies", d["id"], None)))
                      for d in sorted(issued, key=lambda row: (len(row["number"]), row["number"])))
        attachments = sorted(bundle["evidence"], key=lambda row: UUID(row["id"]))
        evidence = tuple(EvidenceLine(UUID(e["id"]), UUID(e["document_id"]), e["sha256"], meta)
                         for e, meta in zip(attachments, metadata, strict=True))
        return ContinuityPlan(opening, lines, expected_next, tuple(drafts), tuple(actions), evidence)

    def start_four(self):
        for slot in range(1, 5):
            self.prepare_owner(slot)
        self.assertTrue(check_readiness(self.pg, self.seats, self.plans)["ready"])
        self.set_seats(True, 1, 2, 3, 4)
        self.set_control(True)
        for slot in range(1, 5):
            self.populate(slot)


class PilotContinuityTest(PilotLedger, unittest.TestCase):
    def setUp(self):
        pg = Cluster()
        self.addCleanup(pg.close)
        pg.start()
        pg.install()
        self.initialize_pilot(pg)

    def test_one_owner_then_four_individual_admissions_without_stopping_the_pilot(self):
        self.prepare_owner(1)
        self.assertEqual(rehearse_opening(self.pg, self.seats, self.plans, slots=(1,)),
                         {"rehearsed": True, "issues": [], "selected": [1], "suspended": []})
        self.assertTrue(check_readiness(self.pg, self.seats, self.plans)["ready"])
        self.set_seats(True, 1)
        self.set_control(True)
        self.populate(1)
        original = [self.ledger(1)]
        inventories = [self.record_inventory(1, "QA-0002")]

        # Keep the first session open across all four admissions. No other
        # account or company existed when the first invoice was issued.
        with self.pg.connect(role="authenticated", user=self.seats[0].account) as first:
            def first_session():
                return first.execute("select entity_id,id,status,number from billing_api.invoice_list order by id").fetchall()

            before = first_session()
            self.assertEqual(len(before), 2)
            for slot in range(2, 6):
                with self.subTest(slot=slot):
                    if slot == 3:
                        self.set_seats(False, 2)
                    active = (1,) if slot == 3 else tuple(range(1, slot))
                    self.prepare_owner(slot, initialize=False)
                    with self.pg.connect(role="authenticated", user=self.seats[-1].account) as pending:
                        self.assertEqual(pending.execute("select * from billing_api.pilot_access").fetchall(), [])
                        self.assertEqual(pending.execute("select * from billing_api.invoice_list").fetchall(), [])
                        self.deny_commands(pending, 1)
                    self.assertEqual(first_session(), before)
                    result = admit_owner(self.pg, self.seats, self.plans[-1], slot=slot, active=active)
                    self.assertEqual(result, {"admitted": True, "slot": slot, "issues": []})
                    retry = admit_owner(self.pg, self.seats, self.plans[-1], slot=slot, active=active)
                    self.assertFalse(retry["admitted"])
                    self.assertTrue(retry["issues"])
                    self.assertEqual(first_session(), before)
                    if slot == 3:
                        with self.pg.connect(role="authenticated", user=self.seats[1].account) as suspended:
                            self.assertEqual(suspended.execute("select * from billing_api.pilot_access").fetchall(), [])
                            self.deny_commands(suspended, 2)
                        self.set_seats(True, 2)
                    self.populate(slot)
                    # Check all earlier owners in both directions. ledger()
                    # also rejects reading, issuing and paying for another issuer.
                    self.assertEqual([self.ledger(i) for i in range(1, slot)], original)
                    original.append(self.ledger(slot))
                    inventories.append(self.record_inventory(slot, "QA-0002"))
                    self.assertEqual(first_session(), before)

        # Only now stop everyone. The references collected as each participant
        # arrived must still match all five companies, even with repeated IDs.
        slots = (1, 2, 3, 4, 5)
        self.set_control(False)
        self.set_seats(False, *slots)
        self.assertEqual(rehearse_reopening(self.pg, self.seats, inventories, slots=slots),
                         {"rehearsed": True, "issues": [], "selected": list(slots), "suspended": []})
        self.assertTrue(check_continuity(self.pg, self.seats, inventories)["ready"])
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("""
                select (select count(*) from billing.archives), (select count(*) from billing.actions),
                       (select count(*) from billing.documents where status='draft'),
                       (select count(*) from billing.access_history where change='series.INSERT'),
                       (select count(*) from billing.dispatches)
            """).fetchone(), (5, 5, 5, 5, 0))

    def test_reopening_requires_complete_drafts_and_action_history(self):
        self.start_four()
        plans = [self.record_inventory(i, "QA-0002") for i in range(1, 5)]
        self.set_control(False)
        self.set_seats(False, 1, 2, 3, 4)
        first, second = plans[:2]

        def check(plan):
            return check_continuity(self.pg, self.seats, [plan, *plans[1:]])

        self.assertTrue(check(first)["ready"])
        self.assertEqual((len(first.draft_digests), len(first.action_digests)), (1, 1))
        # A changed amount with the same action, issuer and document IDs.
        # Only alter the expected row, leaving append-only history untouched.
        with self.pg.connect() as conn:
            conn.execute("set local time zone 'UTC'")
            changed, = conn.execute("""
                select encode(sha256(convert_to(jsonb_set(to_jsonb(a),'{data,amount}',
                       '11'::jsonb)::text,'UTF8')),'hex')
                from billing.actions a where a.entity_id=%s and a.id=%s
            """, (first.entity, self.payment)).fetchone()
        for field, value, reason in (
            ("draft_digests", None, "invalid_inventory"),
            ("action_digests", None, "invalid_inventory"),
            ("evidence", None, "invalid_inventory"),
            ("draft_digests", ("bad",), "invalid_inventory"),
            ("action_digests", first.action_digests * 2, "invalid_inventory"),
            ("draft_digests", (), "draft_mismatch"),
            ("action_digests", (), "actions_mismatch"),
            ("draft_digests", second.draft_digests, "draft_mismatch"),
            ("action_digests", second.action_digests, "actions_mismatch"),
            ("action_digests", (changed,), "actions_mismatch"),
        ):
            with self.subTest(field=field, reason=reason):
                result = check(replace(first, **{field: value}))
                self.assertFalse(result["ready"])
                self.assertEqual(result["issues"], [reason + ":1"])
                self.assertEqual(result["summary"]["verified_series"], 3)
                for private in (str(first.entity), str(self.draft), str(self.payment), changed,
                                *first.draft_digests, *first.action_digests, "Complément"):
                    self.assertNotIn(private, json.dumps(result, ensure_ascii=False))

        # Model a restored draft whose label changed without any change to
        # the count, the issued documents, or their numbering.
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("""
                update billing.documents set content=jsonb_set(content,'{lines,0,label}',
                    to_jsonb('Libellé modifié'::text))
                where entity_id=%s and id=%s and status='draft'
            """, (first.entity, self.draft)).rowcount, 1)
        self.assertEqual(check(first)["issues"], ["draft_mismatch:1"])
        result = check(replace(first, action_digests=(changed,)))
        self.assertEqual(result["issues"], ["draft_mismatch:1", "actions_mismatch:1"])
        self.assertNotIn("Libellé", json.dumps(result, ensure_ascii=False))
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("select count(*) from billing.export_log").fetchone(), (4,))
            self.assertEqual(conn.execute("select count(*) from billing.pilot_seats where enabled").fetchone(), (0,))
            self.assertEqual(conn.execute("select enabled from billing.pilot_control").fetchall(), [(False,)])

    def test_reopening_rejects_a_payment_added_since_export(self):
        self.start_four()
        plans = [self.record_inventory(i, "QA-0002") for i in range(1, 5)]
        # Even a legitimate second payment makes the old reference stale.
        account = self.seats[2].account
        with self.pg.connect(role="authenticated", user=account) as conn:
            data = {"amount": "5", "method": "transfer", "date": str(self.day), "expected_remaining": 330}
            conn.execute("select billing_api.record_action(%s,%s,%s,'payment',%s)",
                         (plans[2].entity, self.invoice, uuid4(), Jsonb(data)))
        updated = self.record_inventory(3, "QA-0002")
        self.assertEqual(len(updated.action_digests), 2)
        self.set_control(False)
        self.set_seats(False, 1, 2, 3, 4)
        result = check_continuity(self.pg, self.seats, plans)
        self.assertFalse(result["ready"])
        self.assertEqual(result["issues"], ["actions_mismatch:3"])
        plans[2] = updated
        self.assertTrue(check_continuity(self.pg, self.seats, plans)["ready"])

    def test_reopening_keeps_original_pdfs_bound_to_the_issuer_and_snapshot(self):
        self.start_four()
        # Two issuers share the invoice number and document ID. Their first
        # invoices predate archiving, only the second ones must have PDFs.
        for slot in (1, 2):
            entity = self.plans[slot - 1].entity
            with self.pg.connect() as conn:
                conn.execute("insert into billing.pdf_issuers values (%s)", (entity,))
            with self.pg.connect(role="authenticated", user=self.seats[slot - 1].account) as conn:
                self.issue_next(conn, slot)
            self.assertEqual(pdf_worker.process_pdf(self.pg.connect, entity), "stored")
        plans = [self.record_inventory(i, "QA-0003" if i <= 2 else "QA-0002") for i in range(1, 5)]
        self.set_control(False)
        self.set_seats(False, 1, 2, 3, 4)
        first, second = plans[0].archives
        other = plans[1].archives[1]
        self.assertIsNone(first.pdf_sha256)
        self.assertNotEqual(second.pdf_sha256, other.pdf_sha256)

        def check(entries=plans):
            return check_continuity(self.pg, self.seats, entries)

        self.assertTrue(check()["ready"])
        for previous, latest, error in (
            (first, replace(second, pdf_sha256=None), "pdf_mismatch:1"),
            (first, replace(second, pdf_sha256=other.pdf_sha256), "pdf_mismatch:1"),
            (replace(first, pdf_sha256=second.pdf_sha256), second, "pdf_mismatch:1"),
            (first, replace(second, pdf_sha256="bad"), "invalid_inventory:1"),
        ):
            with self.subTest(reason=error):
                result = check([replace(plans[0], archives=(previous, latest)), *plans[1:]])
                self.assertFalse(result["ready"])
                self.assertEqual(result["issues"], [error])
                self.assertNotIn(second.pdf_sha256, json.dumps(result))

        # Simulate incomplete restores on the disposable cluster only, leaving
        # every JSON archive and series in its original state.
        with self.pg.connect() as conn:
            copies = {entity: (source, pdf) for entity, source, pdf in conn.execute(
                "select entity_id, source_sha256, content from billing.pdf_copies")}
            conn.execute("truncate billing.pdf_copies")
        self.assertEqual(check()["issues"], ["pdf_mismatch:1", "pdf_mismatch:2"])
        one, two = plans[0].entity, plans[1].entity
        # First issuer gets its own PDF linked to the wrong JSON. The second
        # gets a different company's PDF attached to its own JSON.
        with self.pg.connect() as conn:
            for entity in (one, two):
                conn.execute("""insert into billing.pdf_copies(entity_id,document_id,source_sha256,content)
                                values (%s,%s,%s,%s)""", (entity, self.draft, copies[two][0], copies[one][1]))
        self.assertEqual(check()["issues"], ["pdf_mismatch:1", "pdf_mismatch:2"])
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("select count(*) from billing.export_log").fetchone(), (4,))
            self.assertEqual(conn.execute("select count(*) from billing.pdf_jobs").fetchone(), (0,))
            self.assertEqual(conn.execute("select count(*) from billing.pilot_seats where enabled").fetchone(), (0,))

    def test_extend_after_first_issues_then_reopen_with_one_seat_still_disabled(self):
        self.start_four()
        original = [self.ledger(slot) for slot in range(1, 5)]
        plans = [self.record_inventory(slot, "QA-0002") for slot in range(1, 5)]
        self.assertFalse(check_continuity(self.pg, self.seats, plans)["ready"])

        self.set_control(False)
        self.set_seats(False, 1, 2, 3, 4)
        self.assertTrue(check_continuity(self.pg, self.seats, plans)["ready"])
        self.prepare_owner(5)
        self.assertTrue(check_roster(self.pg, self.seats)["ready"])
        self.assertEqual(check_continuity(self.pg, self.seats, plans)["issues"], ["missing_plan:5"])
        plans.append(ContinuityPlan(self.plans[4], (), "QA-0001", (), (), ()))
        result = check_continuity(self.pg, self.seats[::-1], plans[::-1])
        self.assertTrue(result["ready"], result["issues"])
        self.assertEqual(result["summary"]["verified_series"], 5)
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("select count(*) from billing.export_log").fetchone(), (4,))
            self.assertEqual(conn.execute("select count(*) from billing.pilot_seats where enabled").fetchone(), (0,))
            self.assertEqual(conn.execute("select enabled from billing.pilot_control").fetchall(), [(False,)])
        # The initial opening check cannot be reused to reset a running series.
        self.assertEqual(check_readiness(self.pg, self.seats, self.plans)["issues"],
                         [f"already_issued:{slot}" for slot in range(1, 5)])
        for plan in self.plans[:4]:
            self.assertEqual(initialize_series(self.pg, plan)["issues"], ["already_issued"])
        self.set_seats(True, 1, 2, 3, 4)
        self.set_control(True)
        self.assertEqual([self.ledger(slot) for slot in range(1, 5)], original)
        with self.pg.connect(role="authenticated", user=self.seats[4].account) as fifth:
            self.assertEqual(fifth.execute("select * from billing_api.pilot_access").fetchall(), [])
            self.deny_commands(fifth, 1)
            self.deny_commands(fifth, 5)
        self.set_seats(True, 5)
        self.populate(5)
        original.append(self.ledger(5))

        # Keep a READ COMMITTED session across both operator changes.
        with self.pg.connect(role="authenticated", user=self.seats[0].account) as first:
            self.assertEqual(first.execute("select count(*) from billing_api.invoice_list").fetchone(), (2,))
            self.set_seats(False, 1)
            self.deny_commands(first, 1)
            self.assertEqual(self.ledger(5), original[4])
            with self.pg.connect() as conn:
                sixth = uuid4()
                conn.execute("insert into auth.users values (%s)", (sixth,))
                with self.assertRaises(psycopg.errors.CheckViolation), conn.transaction():
                    conn.execute("insert into billing.pilot_seats values (6,%s,true)", (sixth,))
            self.set_control(False)
            for slot, seat in enumerate(self.seats, 1):
                with self.pg.connect(role="authenticated", user=seat.account) as conn:
                    self.assertEqual(conn.execute("select * from billing_api.balances").fetchall(), [])
                    self.deny_commands(conn, slot)
            self.set_control(True)
            self.assertEqual(first.execute("select * from billing_api.history").fetchall(), [])
            self.deny_commands(first, 1)
            self.assertEqual(self.ledger(5), original[4])
            self.set_seats(True, 1)
            self.assertEqual(self.pay(first, 1), self.payment)

        self.assertEqual([self.ledger(slot) for slot in range(1, 6)], original)
        for slot, seat in enumerate(self.seats, 1):
            with self.pg.connect(role="authenticated", user=seat.account) as conn:
                result = self.issue_next(conn, slot)
                self.assertEqual(result["number"], "QA-0002")
                self.assertEqual(self.issue_next(conn, slot), result)
                preview = conn.execute("select billing_api.series_preview(%s)", (self.plans[slot - 1].entity,)).fetchone()[0]
                self.assertEqual(preview["next_number"], "QA-0003")
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("select count(*) from billing.archives").fetchone(), (10,))
            self.assertEqual(conn.execute("select count(*) from billing.actions where kind='payment'").fetchone(), (5,))
            self.assertEqual(conn.execute("select count(*) from billing.dispatches").fetchone(), (0,))

    def test_reopening_requires_independent_archives_exact_roles_and_every_number(self):
        self.start_four()
        with self.pg.connect(role="authenticated", user=self.seats[0].account) as conn:
            self.issue_next(conn, 1)
        plans = [self.record_inventory(i, "QA-0003" if i == 1 else "QA-0002") for i in range(1, 5)]
        self.set_control(False)
        self.set_seats(False, 1, 2, 3, 4)
        current = plans[0]
        first, second = current.archives

        def check(entries=plans):
            return check_continuity(self.pg, self.seats, entries)

        verify = pilot_continuity._verify
        sessions = []

        def observed(conn, today, plan):
            sessions.append(conn)
            self.assertEqual(conn.execute("show transaction_read_only").fetchone(), ("on",))
            self.assertEqual(conn.execute("show transaction_isolation").fetchone(), ("repeatable read",))
            return verify(conn, today, plan)

        with patch("pilot_continuity._verify", side_effect=observed):
            self.assertTrue(check()["ready"])
        self.assertEqual(len(sessions), 4)
        self.assertTrue(all(c is sessions[0] for c in sessions))
        with patch("pilot_continuity._verify", side_effect=psycopg.Error(second.sha256)):
            self.assertEqual(check(), {"ready": False, "issues": ["check_unavailable"]})
        for change, code in [
            (None, "invalid_entry"),
            (replace(current, opening=None), "invalid_entry"),
            (replace(current, archives=None), "invalid_inventory"),
            (replace(current, archives=(None,)), "invalid_inventory"),
            (replace(current, archives=(first, first)), "inventory_sequence"),
            (replace(current, archives=(first, replace(second, number="QA-0003"))), "inventory_sequence"),
            (replace(current, archives=(first, replace(second, number=first.number))), "inventory_sequence"),
            (replace(current, archives=(first,)), "counter_mismatch"),
            (replace(current, archives=(first, replace(second, document=uuid4()))), "archive_mismatch"),
            (replace(current, archives=(plans[1].archives[0], second)), "archive_mismatch"),
            (replace(current, expected_next="QA-0004"), "next_mismatch"),
        ]:
            with self.subTest(reason=code):
                report = check([change, *plans[1:]])
                self.assertFalse(report["ready"])
                self.assertIn(f"{code}:1", report["issues"])
                for private in (str(first.document), str(current.entity), current.opening.siren,
                                first.number, second.number, second.sha256, current.expected_next):
                    self.assertNotIn(private, json.dumps(report))
        self.assertIn("duplicate_plan:1", check(plans + [current])["issues"])
        self.assertFalse(check_continuity(None, self.seats, plans)["ready"])
        with self.pg.connect() as conn:
            conn.execute("update billing.series set last_value=last_value+1 where entity_id=%s", (current.entity,))
            conn.execute("update public.trainers set id=%s where user_id=%s", (uuid4(), self.seats[1].account))
            conn.execute("update billing.memberships set permission='reader' where user_id=%s", (self.seats[2].account,))
            conn.execute("update billing.series set last_issue_date=last_issue_date-1 where entity_id=%s",
                         (plans[3].entity,))
        report = check()
        self.assertFalse(report["ready"])
        self.assertCountEqual(report["issues"], ["counter_mismatch:1", "profile_mismatch:2", "grants_mismatch:3",
                                                "issuer_mismatch:3", "series_discontinuity:4"])
        for seat in self.seats:
            self.assertNotIn(str(seat.account), json.dumps(report))
            self.assertNotIn(str(seat.trainer), json.dumps(report))
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("select last_value from billing.series where entity_id=%s",
                                          (current.entity,)).fetchone(), (3,))
            self.assertEqual(conn.execute("select count(*) from billing.pilot_seats where enabled").fetchone(), (0,))
            self.assertEqual(conn.execute("select count(*) from billing.export_log").fetchone(), (4,))
