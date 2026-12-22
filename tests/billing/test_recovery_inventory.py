"""Content comparisons must detect changes even if the row count is identical."""
import unittest

from cluster import Cluster
from recovery_inventory import inventory


class RecoveryInventoryTest(unittest.TestCase):
    def setUp(self):
        self.pg = Cluster()
        self.addCleanup(self.pg.close)
        self.pg.start()

    def execute(self, query):
        with self.pg.connect() as conn:
            conn.execute(query)

    def test_equal_counts_and_different_contents(self):
        self.execute("""
            create schema billing;
            create table public.ledger(ref text, amount numeric);
            create table billing.ledger(ref text, amount numeric);
            insert into billing.ledger values ('sample',10.50),('sample',10.50),(null,42);
        """)
        expected = inventory(self.pg)
        self.assertEqual(expected["public", "ledger"][0], 0)
        self.assertEqual(expected["billing", "ledger"][0], 3)
        self.assertNotIn("sample", str(expected))
        self.execute("""
            truncate billing.ledger;
            insert into billing.ledger values (null,42),('sample',10.50),('sample',10.50);
        """)
        self.assertEqual(inventory(self.pg), expected)
        self.execute("update billing.ledger set amount=10.51 where ref='sample'")
        changed = inventory(self.pg)
        self.assertEqual(changed["billing", "ledger"][0], 3)
        self.assertNotEqual(changed["billing", "ledger"][1], expected["billing", "ledger"][1])
        self.execute("drop table public.ledger")
        self.assertNotEqual(inventory(self.pg), changed)

    def test_reject_unsupported_sources(self):
        with self.assertRaises(ValueError):
            inventory(object())
        self.execute("create unlogged table public.ledger(ref text)")
        with self.assertRaisesRegex(ValueError, "Unexpected rehearsal"):
            inventory(self.pg)
