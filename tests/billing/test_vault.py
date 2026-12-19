from datetime import date
import base64
from copy import deepcopy
import hashlib
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest

from cryptography.exceptions import InvalidTag
from services.billing.fixture_vault import FixtureVault,accounting_expiry,canonical,verify_export


def two_receipts():
    bundle={"format":"clementplane-billing-fixture-v1","entity":{"id":"A"},"event_index_version":1,"documents":[],
            "archives":[],"dispatches":[],"sandbox_attempts":[],"sandbox_links":[],"transmission_events":[]}
    for i,code in enumerate(("fr:203","fr:213"),1):
        key={"entity_id":"A","document_id":f"D{i}"}
        snapshot={"number":f"T{i}","simulation":True}
        raw=canonical(snapshot)
        bundle["documents"].append({"entity_id":"A","id":key["document_id"],"status":"issued","snapshot":snapshot})
        bundle["archives"].append({"document_id":key["document_id"],"format":"snapshot-json-v1",
            "base64":base64.b64encode(raw).decode(),"sha256":hashlib.sha256(raw).hexdigest()})
        xml=f"<Invoice>TEST-{i}</Invoice>".encode()
        bundle["dispatches"].append({"document":key["document_id"],"plan":{"channel":"platform"},
            "sha256":hashlib.sha256(xml).hexdigest(),"xml_base64":base64.b64encode(xml).decode(),
            "event_codes":{str(i):code}})
        bundle["sandbox_attempts"].append({**key,"company_id":7,"external_id":f"00000000-0000-4000-8000-00000000000{i}"})
        bundle["sandbox_links"].append({**key,"company_id":7,"provider_document_id":80+i,"outcome":"submitted"})
        bundle["transmission_events"].append({**key,"provider":"superpdp-sandbox","event_id":str(i),
            "code":code,"occurred_at":"2026-12-17T05:30:00Z"})
    return bundle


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

    def test_interrupted_purge_preserves_copy_and_other_issuer(self):
        other=b"Exemplaire fictif distinct"
        self.vault.archive("B","piece",date(2024,2,29),other)
        self.vault.review_hold("B","piece",True,"Litige fictif durable")
        self.vault.review_hold("A","piece",False,"Fin de conservation en recette")
        # Interrupt after both the receipt insertion and the removal of the
        # encrypted copy, before commit. Neither change may outlive the error.
        self.vault.db.execute("""create temp trigger simulate_interruption before delete on holds
            begin select raise(abort,'interruption de recette'); end""")
        after=date(2034,3,1)
        with self.assertRaisesRegex(sqlite3.IntegrityError,"interruption"):
            self.vault.purge_expired_fixture("A","piece",after)
        reopened=FixtureVault(self.path,self.key)
        self.addCleanup(reopened.close)
        self.assertEqual(reopened.restore("A","piece"),self.data)
        self.assertEqual(reopened.db.execute("select count(*) from purge_receipts").fetchone()[0],0)
        self.assertTrue(reopened.purge_expired_fixture("A","piece",after))
        self.assertFalse(reopened.purge_expired_fixture("A","piece",after))
        self.assertFalse(reopened.purge_expired_fixture("B","piece",after))
        self.assertEqual(reopened.restore("B","piece"),other)
        self.assertEqual(reopened.db.execute("select entity,sha256 from purge_receipts").fetchall(),
                         [("A",hashlib.sha256(self.data).hexdigest())])

    def test_ciphertext_and_binding(self):
        self.assertNotIn(self.data,self.path.read_bytes())
        other=FixtureVault(self.path,os.urandom(32))
        self.addCleanup(other.close)
        with self.assertRaises(InvalidTag):
            other.restore("A","piece")
        self.vault.db.execute("update copies set entity='B'")
        with self.assertRaises(InvalidTag):
            self.vault.restore("B","piece")

    def test_receipt_history_roundtrip_and_legacy_copy(self):
        bundle=two_receipts()
        bundle["transmission_events"].reverse()
        receipt=self.vault.archive_export("A","receipts",date.today(),bundle)
        reopened=FixtureVault(self.path,self.key)
        self.addCleanup(reopened.close)
        self.assertEqual(reopened.restore_export("A","receipts",receipt),bundle)
        for dispatch in bundle["dispatches"]:
            del dispatch["event_codes"]
        with self.assertRaises(ValueError):
            verify_export(bundle,"A")
        del bundle["event_index_version"]
        self.assertEqual(len(verify_export(bundle,"A")),4)

    def test_do_not_archive_misassigned_or_incomplete_histories(self):
        for fault in ("moved","deleted","duplicated","substituted","provider","reference","company","index","partial"):
            with self.subTest(fault=fault):
                bundle=two_receipts()
                events=bundle["transmission_events"]
                if fault=="moved": events[1]["document_id"]="D1"
                if fault=="deleted": events.pop()
                if fault=="duplicated": events.append(deepcopy(events[1]))
                if fault=="substituted": events[1]["code"]="fr:203"
                if fault=="provider": events[0]["provider"]="brevo-fixture"
                if fault=="reference": bundle["sandbox_attempts"][1]["external_id"]=bundle["sandbox_attempts"][0]["external_id"]
                if fault=="company":
                    bundle["sandbox_attempts"][1]["company_id"]=8
                    bundle["sandbox_links"][1]["company_id"]=8
                if fault=="index": bundle["dispatches"][0]["event_codes"]=None
                if fault=="partial": del bundle["dispatches"][1]["event_codes"]
                with self.assertRaises(ValueError):
                    self.vault.archive_export("A",fault,date.today(),bundle)
                with self.assertRaises(KeyError):
                    self.vault.restore("A",fault)
