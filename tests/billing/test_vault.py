from datetime import date
import os
from pathlib import Path
import tempfile
import unittest

from cryptography.exceptions import InvalidTag
from services.billing.fixture_vault import FixtureVault,accounting_expiry


class VaultTest(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path=Path(temp.name)/"vault.db"
        self.key=os.urandom(32)
        self.vault=FixtureVault(self.path,self.key)
        self.addCleanup(self.vault.close)
        self.data=b'Facture fictive localement archivee'
        self.vault.archive("A","piece",date(2024,2,29),self.data)

    def test_expiry_hold_and_receipt(self):
        after=date(2034,3,1)
        self.assertEqual(accounting_expiry(date(2024,2,29)),date(2034,2,28))
        self.assertFalse(self.vault.purge_expired_fixture("A","piece",after))
        self.vault.review_hold("A","piece",True,"Litige fictif ouvert")
        self.assertFalse(self.vault.purge_expired_fixture("A","piece",after))
        self.vault.review_hold("A","piece",False,"Fin de conservation vérifiée dans la recette")
        self.assertFalse(self.vault.purge_expired_fixture("A","piece",date(2034,2,28)))
        self.assertTrue(self.vault.purge_expired_fixture("A","piece",after))
        with self.assertRaises(KeyError):
            self.vault.restore("A","piece")
        with self.assertRaisesRegex(ValueError,"purgée"):
            self.vault.archive("A","piece",after,self.data)
        self.assertFalse(self.vault.purge_expired_fixture("A","piece",after))
        self.assertEqual(self.vault.db.execute("select count(*) from purge_receipts").fetchone()[0],1)

    def test_ciphertext_and_binding(self):
        self.assertNotIn(self.data,self.path.read_bytes())
        other=FixtureVault(self.path,os.urandom(32))
        self.addCleanup(other.close)
        with self.assertRaises(InvalidTag):
            other.restore("A","piece")
        self.vault.db.execute("update copies set entity='B'")
        with self.assertRaises(InvalidTag):
            self.vault.restore("B","piece")
