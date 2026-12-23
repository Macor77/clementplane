"""Recover a suspended cohort on a second disposable server, then extend it."""
from contextlib import ExitStack, closing
from dataclasses import replace
from datetime import date, timedelta
import json
import os
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
import unittest
from uuid import UUID, uuid4

from clean_start import fresh, install_on_blank
from cluster import Cluster
from phone_backend import _auth, _register, _request, _rest, _service_roles
from pilot_continuity import ContinuityPlan, check_continuity
from pilot_rehearsal import rehearse_reopening
from recovery_inventory import inventory
from services.billing.fixture_vault import FixtureVault
from test_account_recovery import TRANSIENT, financial
from test_pilot_continuity import PilotLedger
from test_replay import restore_snapshot, snapshot


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE") and os.environ.get("BILLING_TEST_POSTGREST"),
                     "Configurer GoTrue et PostgREST de recette")
class PilotRecoveryTest(PilotLedger, unittest.TestCase):
    def create_profile(self, conn, slot):
        account = {"email": f"local-{slot}@example.invalid", "password": secrets.token_urlsafe(27)}
        self.accounts.append(account)
        user = UUID(_register(self.enrollment, account, "Alice"))
        trainer = uuid4()
        conn.execute("insert into public.trainers(id,user_id,prenom,nom) values (%s,%s,'Alice','Exemple')",
                     (trainer, user))
        return user, trainer

    def connect_group(self, stack, jwt, auth_password, rest_password, expected_numbers):
        self.auth = _auth(stack, self.pg, auth_password, jwt, signup=False)
        self.assertTrue(_request(self.auth, "/settings")["disable_signup"])
        self.assertEqual(len(self.accounts), len(self.seats))
        self.sessions = []
        for account, seat in zip(self.accounts, self.seats):
            session = _request(self.auth, "/token?grant_type=password", data=account)
            self.assertEqual(session["user"]["id"], str(seat.account))
            self.sessions.append(session)
        self.api = _rest(stack, self.pg, rest_password, jwt, self.sessions[0]["access_token"],
                          expected_numbers=expected_numbers)

    def issue_http(self, token, entity):
        return financial(self.api, token, "/rpc/issue_simulation", {
            "p_entity": entity, "p_document": str(self.draft), "p_command": str(self.confirm), "p_revision": 1})

    def check_access(self, enabled, *, issued=False):
        # All issuers share the same document IDs. An unfiltered list, a direct
        # lookup and an issuance retry must each enforce the issuer boundary.
        for slot, session in enumerate(self.sessions, 1):
            token = session["access_token"]
            own = str(self.plans[slot - 1].entity)
            self.assertEqual(financial(self.api, token, "/pilot_access?select=entity_id"),
                             [{"entity_id": own}] if slot in enabled else [])
            rows = financial(self.api, token, "/invoice_list?select=entity_id,number")
            self.assertCountEqual([(r["entity_id"], r["number"]) for r in rows],
                                  [(own, "QA-0001"), (own, "QA-0002" if issued else None)] if slot in enabled else [])
            for plan in self.plans:
                entity = str(plan.entity)
                result = financial(self.api, token, "/rpc/document",
                                   {"p_entity": entity, "p_document": str(self.invoice)})
                if slot in enabled and entity == own:
                    self.assertEqual(result["snapshot"]["amounts"]["gross"], 120 * slot)
                else:
                    self.assertIsNone(result)
                    with self.assertRaisesRegex(RuntimeError, r"HTTP 403$"):
                        self.issue_http(token, entity)

    def verify_suspension(self, plans):
        report = check_continuity(self.pg, self.seats, plans)
        self.assertTrue(report["ready"], report["issues"])
        self.assertEqual(report["summary"]["verified_series"], len(plans))

    @unittest.skipUnless(os.environ.get("BILLING_TEST_CLAMD"), "Configurer le scanner de recette")
    def test_suspension_reconciles_evidence_with_its_original_invoice(self):
        from evidence_lab import worker_connection
        from scan_lab import ScannerLab
        from services.billing.evidence import EvidenceGateway
        from test_auxiliary_files import png
        from test_evidence_intake import attachment, download

        self.accounts = []
        with fresh() as (source, conn), ExitStack() as stack:
            install_on_blank(source, conn)
            self.initialize_pilot(source)
            jwt = secrets.token_urlsafe(48)
            auth_password, rest_password = _service_roles(source)
            with ExitStack() as signup:
                self.enrollment = _auth(signup, source, auth_password, jwt, signup=True)
                self.start_four()
            self.connect_group(stack, jwt, auth_password, rest_password, (None, "QA-0001"))
            owner, other = (s["access_token"] for s in self.sessions[:2])
            entity = str(self.plans[0].entity)
            self.assertEqual(self.issue_http(owner, entity)["number"], "QA-0002")
            doc = {"p_entity": entity, "p_document": str(self.draft)}
            financial(self.api, owner, "/rpc/record_action", {
                **doc, "p_command": str(uuid4()), "p_kind": "open_case", "p_data": {"type": "dispute"}})
            original = png(768)
            payload = attachment(doc, original)
            with ScannerLab() as scanner:
                if not scanner.official:
                    scanner.age = timedelta(hours=1)
                gateway = EvidenceGateway(self.api, worker_connection(source), scanner.scan)
                response = gateway.submit("Bearer " + owner, json.dumps(payload).encode())
                self.assertTrue(response == (200, payload["p_command"]))
            self.assertTrue(download(self.api, owner, payload) == original)
            self.assertIsNone(download(self.api, other, payload))
            plans = [self.record_inventory(i, "QA-0003" if i == 1 else "QA-0002") for i in range(1, 5)]
            self.set_control(False)
            self.set_seats(False, 1, 2, 3, 4)
            self.verify_suspension(plans)
            first = plans[0]
            line, = first.evidence
            self.assertTrue(line.document == self.draft)
            for entries, error in (
                ((), "evidence_mismatch"),
                ((replace(line, document=self.invoice),), "evidence_mismatch"),
                ((replace(line, sha256="0"*64),), "evidence_mismatch"),
                ((replace(line, metadata_sha256="0"*64),), "evidence_mismatch"),
                ((replace(line, document=uuid4()),), "invalid_inventory"),
                ((line, line), "invalid_inventory"),
            ):
                changed = replace(first, evidence=entries)
                result = check_continuity(self.pg, self.seats, [changed, *plans[1:]])
                self.assertFalse(result["ready"])
                self.assertEqual(result["issues"], [error + ":1"])
                self.assertTrue(all(private not in json.dumps(result) for private in (
                    str(line.attachment), str(line.document), line.sha256, line.metadata_sha256, payload["p_name"])))

            # Missing original in this disposable database, unchanged action history.
            with source.connect() as operator:
                operator.execute("truncate billing.evidence")
            result = check_continuity(self.pg, self.seats, plans)
            self.assertEqual(result["issues"], ["evidence_mismatch:1"])
            with source.connect() as operator:
                self.assertEqual(operator.execute("select count(*) from billing.export_log").fetchone(), (4,))
                self.assertEqual(operator.execute("select count(*) from billing.pilot_seats where enabled").fetchone(), (0,))

    def test_loss_of_suspended_pilot_then_fifth_owner(self):
        self.accounts = []
        four, five = range(1, 5), range(1, 6)
        with TemporaryDirectory() as external, closing(
                FixtureVault(Path(external) / "sealed.sqlite", os.urandom(32))) as vault:
            with fresh() as (source, conn), ExitStack() as stack:
                original = source.base
                install_on_blank(source, conn)
                self.initialize_pilot(source)
                jwt = secrets.token_urlsafe(48)
                auth_password, rest_password = _service_roles(source)
                with ExitStack() as signup:
                    self.enrollment = _auth(signup, source, auth_password, jwt, signup=True)
                    self.start_four()
                self.connect_group(stack, jwt, auth_password, rest_password, (None, "QA-0001"))
                self.check_access(four)
                before = [self.ledger(slot) for slot in four]
                plans = [self.record_inventory(slot, "QA-0002") for slot in four]
                self.set_control(False)
                self.set_seats(False, *four)
                self.check_access(())
                self.verify_suspension(plans)
                previous = self.sessions
                baseline = inventory(source)
                vault.archive("pilot", "four", date.today(), snapshot(source, *TRANSIENT))

            self.assertFalse(original.exists())
            self.pg = Cluster()
            self.addCleanup(self.pg.close)
            self.pg.start()
            _, auth_password = restore_snapshot(self.pg, vault.restore("pilot", "four"))

        self.assertTrue(baseline == inventory(self.pg), "Restored cohort data differs")
        self.verify_suspension(plans)
        jwt = secrets.token_urlsafe(48)
        auth_password, rest_password = _service_roles(self.pg, auth_password)
        with ExitStack() as signup:
            self.enrollment = _auth(signup, self.pg, auth_password, jwt, signup=True)
            self.prepare_owner(5)
        plans.append(ContinuityPlan(self.plans[4], (), "QA-0001", (), (), ()))
        self.verify_suspension(plans)
        # No commitment, even after restoring the four original ledgers.
        # Check both the postponed seat and the full five-person configuration.
        for slots in (tuple(four), tuple(five)):
            result = rehearse_reopening(self.pg, self.seats, plans, slots=slots)
            self.assertEqual(result, {"rehearsed": True, "issues": [], "selected": list(slots),
                                      "suspended": [] if 5 in slots else [5]})
            self.verify_suspension(plans)
        stale = [replace(plans[0], action_digests=()), *plans[1:]]
        self.assertEqual(rehearse_reopening(self.pg, self.seats, stale, slots=tuple(five)),
                         {"rehearsed": False, "issues": ["actions_mismatch:1"]})
        self.verify_suspension(plans)
        with ExitStack() as stack:
            self.connect_group(stack, jwt, auth_password, rest_password, ())
            self.check_access(())
            self.set_seats(True, *four)
            self.check_access(())  # Individual approval cannot lift the global suspension.
            self.set_control(True)
            self.check_access(four)
            for session in previous:
                with self.assertRaisesRegex(RuntimeError, r"HTTP 401$"):
                    financial(self.api, session["access_token"], "/invoice_list")
                with self.assertRaisesRegex(RuntimeError, r"HTTP 400$"):
                    _request(self.auth, "/token?grant_type=refresh_token",
                             data={"refresh_token": session["refresh_token"]})
            self.set_seats(True, 5)
            self.populate(5)
            self.assertEqual([self.ledger(slot) for slot in four], before)
            self.check_access(five)
            for session, plan in zip(self.sessions, self.plans):
                args = session["access_token"], str(plan.entity)
                result = self.issue_http(*args)
                self.assertEqual(result["number"], "QA-0002")
                self.assertEqual(self.issue_http(*args), result)
            self.check_access(five, issued=True)
            plans = [self.record_inventory(slot, "QA-0003") for slot in five]
            self.set_control(False)
            self.set_seats(False, *five)
            self.check_access(())
            self.verify_suspension(plans)
            for session in self.sessions:
                _request(self.auth, "/logout", data={}, token=session["access_token"])
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("""
                select (select count(*) from billing.archives), (select count(*) from billing.actions where kind='payment'),
                       (select count(*) from billing.dispatches), (select count(*) from public.email_logs),
                       (select count(*) from auth.sessions)
            """).fetchone(), (10, 5, 0, 0, 0))
