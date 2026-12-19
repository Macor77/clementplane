"""Credit and replacement bounds on the disposable PostgreSQL fixture."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Barrier
import unittest
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb

from cluster import Cluster
import test_foundation as foundation
from test_foundation import value


class CreditLimitsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()
        cls.addClassCleanup(cls.pg.close)
        cls.pg.start()
        cls.pg.install()

    def setUp(self):
        self.f = foundation.BillingTest()
        self.f.pg = self.pg
        self.f.setUp()

    def content(self, *bands):
        def line(price, rate="20", regime="standard"):
            return dict(self.f.content["lines"][0], unit_price=price, quantity="1",
                        discount_pct="0", vat_rate=rate, regime=regime)
        return dict(self.f.content, lines=[line(*args) for args in bands])

    def emit(self, conn, content, original=None, kind=None):
        doc = uuid4()
        self.f.save(conn, doc, content=content, original=original,
                    kind=kind or ("credit" if original else "invoice"))
        self.f.issue(conn, doc)
        return doc

    def reject(self, conn, original, content, code, kind="credit"):
        args = (self.f.entity, self.f.client, kind, original, Jsonb(content))
        for operation in ("preview_document", "review_invoice"):
            with self.assertRaisesRegex(psycopg.Error, code), conn.transaction():
                value(conn, "select billing_api." + operation + "(%s,%s,%s,%s,%s)", args)
        doc = uuid4()
        self.f.save(conn, doc, content=content, kind=kind, original=original)
        with self.assertRaisesRegex(psycopg.Error, code), conn.transaction():
            self.f.issue(conn, doc)
        self.assertIsNone(value(conn, "select number from billing.documents where id=%s", (doc,)))

    def test_partial_credits_cannot_change_or_exhaust_another_band(self):
        with self.f.as_user() as conn:
            doc = self.emit(conn, self.content(("100",), ("90", "10")))
            self.emit(conn, self.content(("90",)), doc)
            # All three fit below the remaining gross, none fits the original rates.
            for line in (("15",), ("1", "5.5"), ("2", "0", "franchise")):
                self.reject(conn, doc, self.content(line), "BILLING_CREDIT_TAX_LIMIT")
            self.reject(conn, doc, self.content(("0",)), "BILLING_CREDIT_LIMIT")
            self.reject(conn, doc, self.content(("100",)), "BILLING_CREDIT_LIMIT")
            self.reject(conn, doc, self.content(("10",)), "BILLING_CREDIT_ORIGINAL_FIRST", "correction")
            # Splitting, reordering and normalizing a rate are legitimate.
            credit = self.emit(conn, self.content(("90", "10.0"), ("5",), ("5", "20.00")), doc)
            self.assertEqual(value(conn, "select remaining from billing_api.balances where id=%s", (doc,)), 0)
            self.assertEqual(value(conn, "select number from billing.documents where id=%s", (credit,)), "TEST-10002")
            self.emit(conn, self.content(("40", "5.5")), doc, "correction")
            self.reject(conn, doc, self.content(("42",)), "BILLING_CORRECTION_EXISTS", "correction")

    def test_zero_rate_regimes_are_distinct(self):
        with self.f.as_user() as conn:
            doc = self.emit(conn, self.content(("100", "0", "franchise")))
            self.reject(conn, doc, self.content(("25", "0", "training_exempt")), "BILLING_CREDIT_TAX_LIMIT")
            self.emit(conn, self.content(("100", "0.00", "franchise")), doc)

    def test_separate_rounding_keeps_the_remaining_tax_creditable(self):
        with self.f.as_user() as conn:
            # 4 cents net, 1 cent VAT. Leaving 2 cents net could never yield 1 cent VAT.
            doc = self.emit(conn, self.content(("0.04",)))
            self.reject(conn, doc, self.content(("0.02",)), "BILLING_CREDIT_ROUNDING")
            self.emit(conn, self.content(("0.01",)), doc)
            self.emit(conn, self.content(("0.03",)), doc)
            # 6 cents net, 1 cent VAT. The last 3 cents are still creditable as 1 + 2.
            doc = self.emit(conn, self.content(("0.06",), ("1", "10")))
            self.emit(conn, self.content(("0.03",)), doc)
            self.reject(conn, doc, self.content(("0.03",)), "BILLING_CREDIT_TAX_LIMIT")
            self.emit(conn, self.content(("0.01",)), doc)
            self.emit(conn, self.content(("0.02",)), doc)
            self.emit(conn, self.content(("1", "10")), doc)
            self.assertEqual(value(conn, "select remaining from billing_api.balances where id=%s", (doc,)), 0)
            # The input domain also allows 50% and 100%. Handle exact half-cent ties.
            high = self.emit(conn, self.content(("0.02", "50"), ("1", "100")))
            self.reject(conn, high, self.content(("0.01", "50")), "BILLING_CREDIT_ROUNDING")
            self.emit(conn, self.content(("0.02", "50"), ("1", "100")), high)

    def test_only_the_post_deposit_amounts_are_available_for_credit(self):
        with self.f.as_user() as conn:
            deposit = self.emit(conn, self.content(("100",)), kind="deposit")
            self.f.action(conn, deposit, "payment", {"amount": "120", "method": "cash", "date": str(date.today())})
            final = self.emit(conn, dict(self.content(("150",), ("100", "10")), deposits=[str(deposit)]))
            self.reject(conn, deposit, self.content(("10",)), "BILLING_CREDIT_LIMIT")
            self.reject(conn, final, self.content(("60",)), "BILLING_CREDIT_TAX_LIMIT")
            self.emit(conn, self.content(("50",), ("100", "10")), final)
            self.assertEqual(value(conn, "select remaining from billing_api.balances where id=%s", (final,)), 0)

    def test_concurrent_partial_credits_recheck_the_band_under_lock(self):
        drafts = [uuid4(), uuid4()]
        with self.f.as_user() as conn:
            doc = self.emit(conn, self.content(("100",), ("100", "10")))
            for draft in drafts:
                self.f.save(conn, draft, kind="credit", content=self.content(("60",)), original=doc)
        gate = Barrier(2)

        def attempt(draft):
            try:
                with self.f.as_user() as conn:
                    gate.wait(timeout=5)
                    self.f.issue(conn, draft)
                return True
            except psycopg.Error as error:
                self.assertIn("BILLING_CREDIT_TAX_LIMIT", str(error))
                return False

        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sum(pool.map(attempt, drafts)), 1)
        with self.f.as_user() as conn:
            self.assertEqual(value(conn, "select applied from billing_api.balances where id=%s", (doc,)), 72)
            self.emit(conn, self.content(("40",), ("100", "10")), doc)
            self.assertEqual(value(conn, "select remaining from billing_api.balances where id=%s", (doc,)), 0)
