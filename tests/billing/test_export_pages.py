"""Reassemble an owner export across independent requests to disposable PostgreSQL."""
import base64
from contextlib import contextmanager
import hashlib
import json
import unittest
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb

from cluster import Cluster
import test_foundation as foundation
from test_foundation import value
from services.billing.fixture_vault import canonical, verify_export


LIMIT = 524288
PARTS = (
    ("documents", None, "id"),
    ("archives", "base64", "document_id"),
    ("evidence", "base64", "id"),
    ("dispatches", "xml_base64", "document"),
    ("manual_handoffs", "xml_base64", "document_id"),
)


def request(section, desc, offset=0, length=1):
    return dict(section=section, id=desc["id"], offset=offset, length=length, sha256=desc["sha256"])


class ExportPagesTest(unittest.TestCase):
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
        self.session = str(uuid4())

    @contextmanager
    def signed_in(self, user=None, aal="aal2", session=None):
        user = user or self.f.owner
        claims = dict(sub=str(user), aal=aal, session_id=self.session if session is None else session)
        with self.f.as_user(user, aal=aal) as conn:
            conn.execute("select set_config('request.jwt.claims',%s,true)", (json.dumps(claims),))
            yield conn

    def begin(self, conn, entity=None):
        entity = entity or self.f.entity
        result = value(conn, "select billing_api.export_begin(%s)", (entity,))
        self.assertEqual(result["entity_id"], str(entity))
        self.assertEqual(result["bundle"]["entity"]["id"], str(entity))
        self.assertNotIn("session_digest", json.dumps(result))
        self.assertNotIn(self.session, json.dumps(result))
        return result["export_id"], result["bundle"]

    def page(self, conn, export_id, items, entity=None):
        entity = entity or self.f.entity
        result = value(conn, "select billing_api.export_page(%s,%s,%s)", (entity, export_id, Jsonb(items)))
        self.assertEqual((result["entity_id"], result["export_id"]), (str(entity), export_id))
        self.assertCountEqual([(i["section"], i["id"], i["offset"]) for i in result["items"]],
                              [(i["section"], i["id"], i["offset"]) for i in items])
        return result["items"]

    def restore(self, export_id, bundle):
        targets, pages = {}, []
        batch, size = [], 0
        for section, field, key in PARTS:
            for index, row in enumerate(bundle[section]):
                desc = row[field] if field else row
                if desc is None and section == "dispatches":
                    continue
                self.assertEqual(set(desc), {"id", "bytes", "sha256"})
                self.assertEqual(desc["id"], row[key])
                self.assertGreater(desc["bytes"], 0)
                self.assertNotIn((section, desc["id"]), targets)
                targets[section, desc["id"]] = (field, index, desc, bytearray())
                for offset in range(0, desc["bytes"], LIMIT):
                    length = min(LIMIT, desc["bytes"] - offset)
                    if len(batch) == 32 or size + length > LIMIT:
                        pages.append(batch)
                        batch, size = [], 0
                    batch.append(request(section, desc, offset, length))
                    size += length
        if batch:
            pages.append(batch)
        self.assertGreater(len(pages), 8)
        for batch in pages:
            # Drop the first half of the proof and replay the same range in
            # another connection. Only acknowledged bytes enter the copy.
            if batch[0]["section"] == "evidence" and batch[0]["offset"] == 0:
                with self.signed_in() as conn:
                    self.page(conn, export_id, batch)
            with self.signed_in() as conn:
                items = self.page(conn, export_id, batch)
            for item in items:
                section, key = item["section"], item["id"]
                data = targets[section, key][3]
                self.assertEqual(item["offset"], len(data))
                part = base64.b64decode("".join(item["base64"].split()), validate=True)
                self.assertEqual(len(part), next(i["length"] for i in batch if i["section"] == section
                                                 and i["id"] == key and i["offset"] == len(data)))
                data.extend(part)
        with self.signed_in() as conn:
            self.assertEqual(self.page(conn, export_id, []), [])
        for (section, _), (field, index, desc, data) in targets.items():
            self.assertEqual(len(data), desc["bytes"])
            self.assertEqual(hashlib.sha256(data).hexdigest(), desc["sha256"])
            if field:
                bundle[section][index][field] = base64.b64encode(data).decode()
            else:
                bundle[section][index] = json.loads(data)
                self.assertEqual(bundle[section][index]["id"], desc["id"])

    def test_large_export_resumes_and_matches_originals(self):
        f = self.f
        docs = [uuid4() for _ in range(120)]
        header = b"%PDF-1.7\n"
        proof = header + b"A" * (LIMIT - len(header)) + b"B" * LIMIT
        with self.signed_in() as conn:
            for doc in docs[:-2]:
                f.save(conn, doc)
                f.issue(conn, doc)
            f.action(conn, docs[0], "open_case", {"type": "dispute"})
            value(conn, "select billing_api.store_evidence(%s,%s,%s,'preuve.pdf','application/pdf',%s)",
                  (f.entity, docs[0], uuid4(), base64.b64encode(proof).decode()))
        # Two fictional XML originals, one per transmission path.
        with self.pg.connect() as conn:
            conn.execute("""update billing.entities set french_services=true,reform_group='large_eti',
                         tax_basis='cash',routing_address=siren where id=%s""", (f.entity,))
            conn.execute("""update billing.customers set fiscal_verified=true,siren='000000002',
                         routing_address='000000002' where entity_id=%s""", (f.entity,))
        with self.signed_in() as conn:
            for doc in docs[-2:]:
                f.save(conn, doc)
                f.issue(conn, doc)
            value(conn, "select billing_api.prepare_delivery(%s,%s,%s)", (f.entity, docs[-2], uuid4()))
            value(conn, "select billing_api.fixture_handoff(%s,%s,'reserve',null,null)", (f.entity, docs[-1]))
            export_id, bundle = self.begin(conn)
        self.assertEqual(len(bundle["documents"]), 120)
        self.assertEqual(len(bundle["archives"]), 120)
        self.assertEqual(bundle["evidence"][0]["base64"]["bytes"], len(proof))
        self.assertEqual(bundle["dispatches"][0]["xml_base64"]["id"], str(docs[-2]))
        self.assertEqual(bundle["manual_handoffs"][0]["xml_base64"]["id"], str(docs[-1]))
        with self.signed_in() as conn:
            too_many = [request("documents", d) for d in bundle["documents"][:33]]
            too_large = [request("evidence", bundle["evidence"][0]["base64"], length=LIMIT), too_many[0]]
            for invalid in (too_many, too_large):
                with self.assertRaises(psycopg.Error), conn.transaction():
                    self.page(conn, export_id, invalid)
        self.restore(export_id, bundle)
        self.assertEqual(base64.b64decode(bundle["evidence"][0]["base64"]), proof)
        hashes = verify_export(bundle, f.entity)
        self.assertEqual({key[1] for key in hashes if key[0] == "archives"}, {str(d) for d in docs})
        with self.signed_in() as conn:
            full = value(conn, "select billing_api.export_entity(%s)", (f.entity,))
        self.assertNotIn("session_digest", json.dumps(full))
        # Only the second request's own log entry and PostgreSQL line wraps differ.
        self.assertEqual(len(bundle["exports"]), 1)
        self.assertEqual(len(full["exports"]), 2)
        full["exports"].pop()
        full["recovery_index"]["counts"]["exports"] -= 1
        for section, field, _ in PARTS[1:]:
            for row in full[section]:
                row[field] = "".join(row[field].split())
        self.assertEqual(hashlib.sha256(canonical(bundle)).digest(), hashlib.sha256(canonical(full)).digest())

    def test_range_validation_and_stale_draft(self):
        f, doc = self.f, uuid4()
        with self.signed_in() as conn:
            f.save(conn, doc)
            export_id, bundle = self.begin(conn)
        desc, = bundle["documents"]
        item = request("documents", desc)
        with self.signed_in() as conn:
            self.page(conn, export_id, [item])
            for bad in (None, {}, [dict(item, id=str(uuid4()))], [dict(item, sha256="0"*64)],
                        [dict(item, section="customers")], [dict(item, offset=-1)], [dict(item, length=0)],
                        [dict(item, offset=0.5)], [dict(item, length="1")], [dict(item, offset=True)],
                        [dict(item, length=-1)], [dict(item, offset=desc["bytes"])],
                        [dict(item, offset=1, length=desc["bytes"])], [item, dict(item, id=str(uuid4()))]):
                with self.subTest(items=bad), self.assertRaises(psycopg.Error), conn.transaction():
                    self.page(conn, export_id, bad)
        with self.signed_in() as conn:
            f.save(conn, doc, revision=1, content=dict(f.content, notes="Version suivante"))
        with self.signed_in() as conn:
            with self.assertRaises(psycopg.Error), conn.transaction():
                self.page(conn, export_id, [dict(item, offset=1)])
            fresh_id, fresh = self.begin(conn)
            self.assertNotEqual(fresh["documents"][0]["sha256"], desc["sha256"])
            self.page(conn, fresh_id, [request("documents", fresh["documents"][0])])

    def test_every_request_checks_owner_session_and_issuer(self):
        f = self.f
        with self.pg.connect() as conn:
            conn.execute("insert into billing.memberships values (%s,'trainer',%s,'owner')", (f.entity, f.other))
            conn.execute("insert into billing.memberships values (%s,'trainer',%s,'owner')", (f.other_entity, f.owner))
        with self.signed_in() as conn:
            f.save(conn, uuid4())
            f.save(conn, uuid4(), entity=f.other_entity, client=f.other_client)
            export_id, bundle = self.begin(conn)
            other_id, other = self.begin(conn, f.other_entity)
            batch = [request("documents", bundle["documents"][0])]
            self.page(conn, export_id, batch)
        denied = psycopg.errors.InsufficientPrivilege
        for options in (dict(aal="aal1"), dict(session=""), dict(user=f.reader), dict(user=f.editor)):
            with self.signed_in(**options) as conn:
                with self.assertRaises(denied), conn.transaction():
                    self.begin(conn)
                with self.assertRaises(denied), conn.transaction():
                    self.page(conn, export_id, batch)
        with self.assertRaises(denied), f.as_user() as conn:
            self.begin(conn)
        for options in (dict(user=f.other), dict(session=str(uuid4()))):
            with self.assertRaises(denied), self.signed_in(**options) as conn:
                self.page(conn, export_id, batch)
        with self.signed_in() as conn:
            for invalid in (other_id, str(uuid4())):
                with self.assertRaises(denied), conn.transaction():
                    self.page(conn, invalid, [])
            with self.assertRaises(psycopg.Error), conn.transaction():
                self.page(conn, export_id, [request("documents", other["documents"][0])])
        for sql in ("update billing.pilot_seats set enabled=false where user_id=%s",
                    "update billing.memberships set permission='reader' where user_id=%s"):
            with self.pg.connect() as conn:
                conn.execute("update billing.pilot_seats set enabled=true where user_id=%s", (f.owner,))
                conn.execute(sql, (f.owner,))
            with self.signed_in() as conn:
                for items in (batch, []):
                    with self.assertRaises(denied), conn.transaction():
                        self.page(conn, export_id, items)
