"""Recover interrupted local jobs after losing the whole disposable server."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, timedelta
import hashlib
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4

from psycopg.types.json import Jsonb

from clean_start import fresh, install_on_blank
from cluster import Cluster
from recovery_inventory import inventory
from services.billing import pdf_worker, report_worker
from services.billing.fixture_vault import FixtureVault
from test_replay import FIXTURES, execute, restore_snapshot, snapshot


def claim_response(pg):
    with pg.connect(role="service_role") as conn:
        return conn.execute("select id,lock_id from public.claim_mission_response()").fetchall()


def mark_sending(pg, claim):
    # Only the SQL state transition. Never start a mail worker or provider.
    with pg.connect(role="service_role") as conn:
        return conn.execute("select public.start_mission_response_send(%s,%s)", claim).fetchone()[0]


def race(fn, *args):
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(fn, *args) for _ in range(2)]
        return [task.result() for task in futures]


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE"), "Configurer le binaire GoTrue de recette")
class WorkerRecoveryTest(unittest.TestCase):
    def issue_and_pay(self, pg):
        # The mission fixture already has QA-0001 and a pending report. Use
        # the same number in the second company and recover its workers only.
        client, doc = uuid4(), uuid4()
        with pg.connect() as conn:
            entity, user, day = conn.execute("""
                select e.id,m.user_id,(now() at time zone 'Europe/Paris')::date
                from billing.entities e join billing.memberships m on m.entity_id=e.id
                where e.siren='000000002'""").fetchone()
            conn.execute("insert into billing.pdf_issuers values (%s)", (entity,))
            conn.execute("""update billing.entities set french_services=true,reform_group='large_eti',
                            tax_basis='cash' where id=%s""", (entity,))
            conn.execute("""insert into billing.customers
                (entity_id,id,legal_name,address,category,fiscal_verified,email_consent,billing_email)
                values (%s,%s,'Client fictif','Rue test','individual',true,true,'client@example.invalid')""",
                         (entity, client))
        content = {"service_date": str(day), "due_date": str(day + timedelta(days=30)),
                   "lines": [{"label": "Formation", "unit": "jour", "quantity": "1",
                              "unit_price": "100", "regime": "standard", "vat_rate": "20"}]}
        payment = {"amount": "30.00", "date": str(day), "method": "transfer", "expected_remaining": 120}
        with pg.connect(role="authenticated", user=user) as conn:
            conn.execute("select billing_api.save_draft(%s,%s,%s,0,%s,'invoice',null,%s)",
                         (entity, doc, uuid4(), client, Jsonb(content)))
            issued = conn.execute("select billing_api.issue_simulation(%s,%s,%s,1)",
                                  (entity, doc, uuid4())).fetchone()[0]
            self.assertEqual(issued["number"], "QA-0001")
            conn.execute("select billing_api.record_action(%s,%s,%s,'payment',%s)",
                         (entity, doc, uuid4(), Jsonb(payment)))
        return entity, doc

    def recover_billing(self, pg, entity, doc, pdf, report):
        self.assertEqual(pdf_worker.process_pdf(pg.connect, entity), "idle")
        self.assertEqual(report_worker.process_day(pg.connect, entity), "idle")
        # Age only these two live reservations, without waiting or changing the server clock.
        with pg.connect() as conn:
            self.assertEqual(conn.execute("""update billing.pdf_jobs set available_at=now()-interval '1 second'
                where entity_id=%s and lease=%s""", (entity, pdf["lease"])).rowcount, 1)
            self.assertEqual(conn.execute("""update billing.report_jobs set available_at=now()-interval '1 second'
                where entity_id=%s and lease=%s""", (entity, report["lease"])).rowcount, 1)
        self.assertCountEqual(race(pdf_worker.process_pdf, pg.connect, entity), ["stored", "idle"])
        self.assertCountEqual(race(report_worker.process_day, pg.connect, entity), ["prepared", "idle"])
        # Late callbacks from pre-outage workers must never replace a recovered result.
        with pg.connect(role="billing_pdf_worker") as conn:
            self.assertFalse(conn.execute("select billing.finish_pdf(%s,%s,%s,%s,%s)",
                (entity, doc, pdf["lease"], pdf["sha256"], b"%PDF-1.7\nStale\n%%EOF")).fetchone()[0])
        self.assertFalse(report_worker.finish(pg.connect, report, report_worker.calculate(report)))
        with pg.connect() as conn:
            self.assertEqual(conn.execute("select count(*) from billing.pdf_jobs").fetchone()[0], 0)
            copy, = conn.execute("select entity_id,document_id,source_sha256,content from billing.pdf_copies").fetchall()
            self.assertEqual(copy[:3], (entity, doc, hashlib.sha256(pdf["source"].encode()).digest()))
            self.assertTrue(copy[3].startswith(b"%PDF-") and copy[3].endswith(b"%%EOF"))
            self.assertEqual(conn.execute("""select entity_id,report_day::text,revision,
                draft#>>'{payment,subtotals,0,amount}' from billing.report_drafts""").fetchall(),
                [(entity, report["day"], report["revision"], "30.00")])
            self.assertCountEqual(conn.execute("select entity_id=%s,status,lease from billing.report_jobs",
                                               (entity,)).fetchall(),
                                  [(False, "pending", None), (True, "prepared", None)])

    def test_loss_before_and_during_provider_request(self):
        with TemporaryDirectory() as external, closing(
                FixtureVault(Path(external) / "sealed.sqlite", os.urandom(32))) as vault:
            with fresh() as (source, conn):
                original = source.base
                install_on_blank(source, conn)
                conn.execute("set clementplane.keep_fixture='local_restore_source'")
                execute(conn, FIXTURES / "mission_invoice.sql")
                conn.execute("reset clementplane.keep_fixture")
                entity, doc = self.issue_and_pay(source)
                with source.connect(role="billing_pdf_worker") as worker:
                    pdf = worker.execute("select billing.reserve_pdf(%s)", (entity,)).fetchone()[0]
                report = report_worker.reserve(source.connect, entity)
                claim, = claim_response(source)
                expected = {}
                for state in ("processing", "sending"):
                    if state == "sending":
                        self.assertTrue(mark_sending(source, claim))
                    expected[state] = inventory(source)
                    vault.archive("workers", state, date.today(), snapshot(source))
            self.assertFalse(original.exists())
            for state, before in expected.items():
                with self.subTest(state=state), closing(Cluster()) as pg:
                    pg.start()
                    restore_snapshot(pg, vault.restore("workers", state))
                    self.assertTrue(inventory(pg) == before, "Restored queues differ from source")
                    changed = {("public", "mission_response_outbox")}
                    self.assertEqual(claim_response(pg), [])
                    with pg.connect() as conn:
                        self.assertEqual(conn.execute("""update public.mission_response_outbox
                            set locked_at=now()-interval '6 minutes' where id=%s and status=%s""",
                            (claim[0], state)).rowcount, 1)
                    retries = [row for batch in race(claim_response, pg) for row in batch]
                    if state == "processing":
                        # Only an interrupted preparation may be claimed a second time.
                        retry, = retries
                        self.assertEqual(retry[0], claim[0])
                        self.assertNotEqual(retry[1], claim[1])
                        result = ("processing", 2)
                    else:
                        # Ambiguous delivery must stay held, even when other workers restart.
                        self.assertEqual(retries, [])
                        result = ("uncertain", 1)
                        self.recover_billing(pg, entity, doc, pdf, report)
                        changed.update(("billing", table) for table in
                                       ("pdf_jobs", "pdf_copies", "report_jobs", "report_drafts"))
                    self.assertFalse(mark_sending(pg, claim))
                    self.assertEqual(claim_response(pg), [])
                    with pg.connect() as conn:
                        self.assertEqual(conn.execute("select status,attempts from public.mission_response_outbox")
                                         .fetchall(), [result])
                        self.assertEqual(conn.execute("select count(*) from public.email_logs").fetchone()[0], 0)
                        self.assertEqual(conn.execute("select count(*) from billing.dispatches").fetchone()[0], 0)
                    # Including invoice numbers, payments, source archives and mission history.
                    after = inventory(pg)
                    self.assertEqual({key for key in before.keys() | after.keys()
                                      if before.get(key) != after.get(key)}, changed)
