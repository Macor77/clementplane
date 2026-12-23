"""Offline recovery of stored invoice and credit note PDFs from a mixed export."""
import base64
from datetime import date
import hashlib
import unittest
from uuid import uuid4

from cryptography.exceptions import InvalidTag
from services.billing.fixture_vault import FixtureVault, canonical, verify_export


def encoded(data):
    return {"base64": base64.encodebytes(data).decode(), "sha256": hashlib.sha256(data).hexdigest()}


def inventory(bundle):
    index = dict(entity_id=bundle["entity"]["id"], dispatches={}, evidence={}, payments={},
                 counts={k: len(v) for k, v in bundle.items() if isinstance(v, list)},
                 archives={a["document_id"]: a["sha256"] for a in bundle["archives"]})
    if bundle["recovery_index_version"] >= 2:
        index["manual_handoffs"] = {}
    if bundle["recovery_index_version"] == 3:
        index["pdf_copies"] = {p["document_id"]: [p["source_sha256"], p["sha256"]]
                               for p in bundle["pdf_copies"]}
    bundle["recovery_index"] = index


def sample(version=3, marker=1):
    entity = str(uuid4())
    day = "2026-12-19"
    bundle = {k: [] for k in ("documents", "archives", "dispatches", "transmission_events",
                               "events", "evidence", "actions", "report_status", "report_drafts",
                               "sandbox_attempts", "sandbox_links", "bank_history", "customers",
                               "missions", "applied_deposits", "exports")}
    bundle.update(format="clementplane-billing-fixture-v1", entity={"id": entity, "siren": "000000001"},
                  event_index_version=1, recovery_index_version=version,
                  access_history=[dict(entity_id=entity, change="series.INSERT",
                                       details=dict(prefix="T-", last_value=0, date=None))],
                  series=dict(entity_id=entity, prefix="T-", last_value=3, last_issue_date=day))
    if version >= 2:
        bundle["manual_handoffs"] = []
    for i, kind in enumerate(("invoice", "invoice", "credit"), 1):
        doc, number = str(uuid4()), f"T-{i}"
        snapshot = dict(simulation=True, seller={"siren": "000000001"}, number=number, issued_on=day, kind=kind)
        if version == 3 and i > 1:
            snapshot["pdf_archive"] = marker
        original = None
        if kind == "credit":
            original = bundle["documents"][1]["id"]
            snapshot["original_number"] = "T-2"
        bundle["documents"].append(dict(id=doc, entity_id=entity, number=number, status="issued",
                                        kind=kind, original_id=original, snapshot=snapshot))
        archive = encoded(canonical(snapshot))
        bundle["archives"].append(dict(document_id=doc, format="snapshot-json-v1", **archive))
        if "pdf_archive" in snapshot:
            data = f"%PDF-1.7\n% Fiction {number}\n%%EOF\r\n".encode()
            bundle.setdefault("pdf_copies", []).append(dict(document_id=doc, entity_id=entity,
                                                          source_sha256=archive["sha256"], **encoded(data)))
    inventory(bundle)
    return bundle


class PdfVaultTest(unittest.TestCase):
    def test_exact_restore_and_separate_key(self):
        vault = FixtureVault(":memory:", bytes(range(32)))
        other = FixtureVault(":memory:", bytes(reversed(range(32))))
        self.addCleanup(vault.close)
        self.addCleanup(other.close)
        for version in (1, 2, 3):
            bundle = sample(version)
            entity = bundle["entity"]["id"]
            if version == 3:
                bundle["pdf_copies"].reverse()
                hashes = verify_export(bundle, entity)
                for row in bundle["pdf_copies"]:
                    self.assertEqual(hashes["pdf_copies", row["document_id"], None], row["sha256"])
            receipt = vault.archive_export(entity, "lot", date(2026, 12, 31), bundle)
            self.assertEqual(vault.restore_export(entity, "lot", receipt), bundle)
        with self.assertRaises(ValueError):
            vault.restore_export(entity, "lot", "0" * 64)
        vault.db.backup(other.db)
        with self.assertRaises(InvalidTag):
            other.restore_export(entity, "lot", receipt)

    def test_binding_and_completeness_even_with_rebuilt_inventory(self):
        for fault in ("missing", "duplicate", "other_issuer", "other_source", "unexpected_copy"):
            bundle = sample()
            rows = bundle["pdf_copies"]
            if fault == "missing":
                rows.pop()
            elif fault == "duplicate":
                rows.append(rows[0].copy())
            elif fault == "other_issuer":
                rows[0]["entity_id"] = str(uuid4())
            elif fault == "other_source":
                rows[0]["source_sha256"] = rows[1]["source_sha256"]
            else:
                legacy = bundle["archives"][0]
                rows.append(dict(rows[0], document_id=legacy["document_id"], source_sha256=legacy["sha256"]))
            inventory(bundle)
            with self.subTest(fault=fault), self.assertRaises(ValueError):
                verify_export(bundle, bundle["entity"]["id"])

    def test_bytes_and_digest_permutation(self):
        for keys in (("base64",), ("base64", "sha256")):
            bundle = sample()
            a, b = bundle["pdf_copies"]
            for key in keys:
                a[key], b[key] = b[key], a[key]
            with self.subTest(keys=keys), self.assertRaises(ValueError):
                verify_export(bundle, bundle["entity"]["id"])

    def test_invalid_pdf_with_matching_hash(self):
        header, trailer = b"%PDF-1.7\n", b"\n%%EOF"
        limit = header + b"x" * (8 * 1024 * 1024 - len(header + trailer)) + trailer
        bundle = sample()
        bundle["pdf_copies"][0].update(encoded(limit))
        inventory(bundle)
        verify_export(bundle, bundle["entity"]["id"])
        for raw in (b"invoice" + trailer, header, header + trailer + b"extra", limit + b"\n"):
            bundle = sample()
            bundle["pdf_copies"][0].update(encoded(raw))
            inventory(bundle)
            with self.subTest(size=len(raw)), self.assertRaises(ValueError):
                verify_export(bundle, bundle["entity"]["id"])

    def test_invalid_marker_and_downgrade(self):
        for marker in (True, "1", 0, None):
            bundle = sample(marker=marker)
            with self.subTest(marker=marker), self.assertRaises(ValueError):
                verify_export(bundle, bundle["entity"]["id"])
        # True and 1 compare equal in Python, but the frozen JSON must carry an integer.
        bundle = sample(marker=True)
        for doc in bundle["documents"][1:]:
            doc["snapshot"]["pdf_archive"] = 1
        with self.assertRaises(ValueError):
            verify_export(bundle, bundle["entity"]["id"])
        bundle = sample()
        del bundle["pdf_copies"]
        bundle["recovery_index_version"] = 2
        inventory(bundle)
        with self.assertRaises(ValueError):
            verify_export(bundle, bundle["entity"]["id"])
        for key in ("manual_handoffs", "recovery_index_version", "recovery_index"):
            del bundle[key]
        with self.assertRaises(ValueError):
            verify_export(bundle, bundle["entity"]["id"])
