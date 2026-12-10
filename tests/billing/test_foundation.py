"""Run with python -m unittest discover -s tests/billing -v."""
import base64
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import date, timedelta
import hashlib
from threading import Barrier
import unittest
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb
from cluster import Cluster, DDL


def value(conn, sql, args=()):
    return conn.execute(sql, args).fetchone()[0]


class BillingTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()
        cls.addClassCleanup(cls.pg.close)
        cls.pg.start()
        cls.pg.install()

    def setUp(self):
        self.owner, self.reader, self.editor, self.of, self.other, self.admin = [uuid4() for _ in range(6)]
        self.entity, self.other_entity, self.of_entity, self.client, self.other_client = [uuid4() for _ in range(5)]
        with self.pg.connect() as conn:
            for uid in (self.owner,self.reader,self.editor,self.of,self.other,self.admin):
                conn.execute("insert into auth.users values (%s)", (uid,))
            for uid in (self.owner,self.reader,self.editor,self.other):
                conn.execute("insert into public.trainers values (%s,%s)", (uuid4(),uid))
            for uid in (self.of,self.owner):
                conn.execute("insert into public.organization_members values (%s,'owner')", (uid,))
            conn.execute("insert into public.platform_admins values (%s)", (self.admin,))
            for entity, kind in [(self.entity,"trainer"),(self.other_entity,"trainer"),(self.of_entity,"organization")]:
                # Sequential fictional identifiers, unique in this disposable database.
                siren = value(conn,"select lpad((count(*)+1)::text,9,'0') from billing.entities")
                conn.execute("insert into billing.entities values (%s,%s,%s,'Atelier test','Rue de la recette','Virement à 30 jours')",
                             (entity,kind,siren))
                conn.execute("insert into billing.series values (%s,'TEST-',9999,current_date-1)",(entity,))
            for entity, kind, uid, permission in [
                (self.entity,"trainer",self.owner,"owner"), (self.entity,"trainer",self.reader,"reader"),
                (self.entity,"trainer",self.editor,"editor"), (self.other_entity,"trainer",self.other,"owner"),
                (self.of_entity,"organization",self.owner,"owner"), (self.entity,"trainer",self.of,"editor")]:
                conn.execute("insert into billing.memberships values (%s,%s,%s,%s)",(entity,kind,uid,permission))
            for entity,client in ((self.entity,self.client),(self.other_entity,self.other_client)):
                conn.execute("insert into billing.customers values (%s,%s,'Client fictif','Rue du test',null,'À réception')",
                             (entity,client))
        self.content = {"lines":[{"label":"Formation", "unit":"jour", "quantity":"1.5","unit_price":"21.05",
                                 "discount_pct":"10","regime":"standard","vat_rate":"20"}],
                        "service_date":str(date.today()),"due_date":str(date.today()+timedelta(days=30))}

    def as_user(self, uid=None, **kw):
        return self.pg.connect(role="authenticated", user=uid or self.owner, **kw)

    def save(self, conn, doc, cmd=None, revision=0, client=None, entity=None, content=None, kind="invoice", original=None):
        return value(conn,"select billing.save_draft(%s,%s,%s,%s,%s,%s,%s,%s)",(
            entity or self.entity,doc,cmd or uuid4(),revision,client or self.client,kind,original,
            Jsonb(self.content if content is None else content)))

    def issue(self, conn, doc, cmd=None, revision=1):
        return value(conn,"select billing.issue_simulation(%s,%s,%s,%s)",(self.entity,doc,cmd or uuid4(),revision))

    def test_isolation_and_combined_roles(self):
        doc = uuid4()
        with self.as_user() as conn:
            self.save(conn,doc)
            self.assertEqual(value(conn,"select array_agg(id) from billing.entities"),[self.entity])
        for uid, expected in ((self.reader,1),(self.other,0),(self.of,0),(self.admin,0)):
            with self.subTest(uid=uid), self.as_user(uid) as conn:
                self.assertEqual(value(conn,"select count(*) from billing.documents where id=%s",(doc,)),expected)
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.as_user(uid) as conn:
                self.issue(conn,doc)
        with self.as_user(self.editor) as conn:
            self.assertEqual(self.save(conn,doc,revision=1)["revision"],2)
        with self.assertRaisesRegex(psycopg.Error,"CUSTOMER_UNAVAILABLE"), self.as_user() as conn:
            self.save(conn,uuid4(),client=self.other_client)

    def test_private_grants_and_provisioning(self):
        for role in ("anon","service_role"):
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.pg.connect(role=role) as conn:
                conn.execute("select * from billing.entities")
        for table in ("memberships","entities","events","archives","documents","series"):
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.as_user() as conn:
                conn.execute(psycopg.sql.SQL("delete from billing.{}").format(psycopg.sql.Identifier(table)))
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select bool_and(relrowsecurity) from pg_class where relnamespace='billing'::regnamespace and relkind='r'"),True)
            self.assertFalse(value(conn,"select rolcanlogin or rolbypassrls or rolsuper from pg_roles where rolname='billing_writer'"))
            self.assertEqual(value(conn,"select count(*) from pg_proc where pronamespace='billing'::regnamespace and prosecdef and has_function_privilege('authenticated',oid,'execute') and (proowner <> 'billing_writer'::regrole or proconfig is null)"),0)
        with self.assertRaisesRegex(psycopg.Error,"base de recette"), self.pg.connect() as conn:
            conn.execute((DDL/"001_foundation.sql").read_text())

    def test_retry_edit_conflict_and_revoke(self):
        doc, cmd = uuid4(),uuid4()
        with self.as_user() as conn:
            first = self.save(conn,doc,cmd)
            self.assertEqual(first,self.save(conn,doc,cmd))
            self.save(conn,doc,revision=1,content={"lines":[]})
            self.assertEqual(first,self.save(conn,doc,cmd))
        with self.assertRaisesRegex(psycopg.Error,"COMMAND_CONFLICT"), self.as_user() as conn:
            self.save(conn,uuid4(),cmd)
        with self.assertRaisesRegex(psycopg.Error,"REVISION_CONFLICT"), self.as_user() as conn:
            self.save(conn,doc,revision=1)
        with self.pg.connect() as conn:
            conn.execute("delete from billing.memberships where entity_id=%s and user_id=%s",(self.entity,self.owner))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.as_user() as conn:
            self.save(conn,doc,cmd)

    def test_immutable_snapshot_and_retention(self):
        doc = uuid4()
        with self.as_user() as conn:
            self.save(conn,doc)
            issued = self.issue(conn,doc)
            self.assertEqual(issued["number"],"TEST-10000")
        with self.pg.connect() as conn:
            conn.execute("update billing.customers set legal_name='Nom corrigé' where entity_id=%s",(self.entity,))
            conn.execute("delete from auth.users where id=%s",(self.owner,))
            frozen = value(conn,"select snapshot from billing.documents where id=%s",(doc,))
            self.assertEqual(frozen["buyer"]["name"],"Client fictif")
            self.assertEqual(frozen["terms"],"À réception")
            self.assertEqual(frozen["amounts"]["gross"],34.1)
            self.assertEqual(value(conn,"select count(*) from billing.events where document_id=%s",(doc,)),2)
            self.assertEqual(value(conn,"select count(*) from billing.archives where document_id=%s",(doc,)),1)
        for sql in ("delete from billing.documents where id=%s", "update billing.documents set content='{}' where id=%s",
                    "delete from billing.events where document_id=%s","delete from billing.archives where document_id=%s"):
            with self.assertRaisesRegex(psycopg.Error,"IMMUTABLE"), self.pg.connect() as conn:
                conn.execute(sql,(doc,))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.as_user() as conn:
            self.issue(conn,doc)

    def test_no_number_on_failure_or_rollback(self):
        doc = uuid4()
        with self.as_user() as conn:
            self.save(conn,doc,content={})
        with self.assertRaisesRegex(psycopg.Error,"LINES_REQUIRED"), self.as_user() as conn:
            self.issue(conn,doc)
        with self.as_user() as conn:
            self.save(conn,doc,revision=1)
        with self.assertRaisesRegex(RuntimeError,"rollback"), self.as_user() as conn:
            self.issue(conn,doc,revision=2)
            raise RuntimeError("rollback")
        with self.as_user() as conn:
            self.assertEqual(self.issue(conn,doc,revision=2)["number"],"TEST-10000")

    def test_concurrent_issue_and_replay(self):
        doc = uuid4()
        with self.as_user() as conn:
            self.save(conn,doc)
        def run(jobs):
            ready = Barrier(len(jobs))
            def worker(job):
                with self.as_user() as conn:
                    ready.wait(timeout=10)
                    return self.issue(conn,*job)["number"]
            with ThreadPoolExecutor(max_workers=len(jobs)) as workers:
                return list(workers.map(worker,jobs))
        cmd = uuid4()
        self.assertEqual(run([(doc,cmd)]*4),["TEST-10000"]*4)
        docs = [uuid4() for _ in range(8)]
        with self.as_user() as conn:
            for item in docs:
                self.save(conn,item)
        self.assertEqual(sorted(run([(item,uuid4()) for item in docs])),[f"TEST-{n}" for n in range(10001,10009)])
        with self.assertRaisesRegex(psycopg.Error,"REVISION_CONFLICT"), self.as_user() as conn:
            self.issue(conn,doc)
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select last_value from billing.series where entity_id=%s",(self.other_entity,)),9999)
            self.assertEqual(value(conn,"select count(*) from billing.archives where entity_id=%s",(self.entity,)),9)

    def test_one_account_two_businesses_can_reuse_the_same_local_identifiers(self):
        doc, command = uuid4(), uuid4()
        with self.pg.connect() as conn:
            conn.execute("insert into billing.memberships values (%s,'trainer',%s,'owner')",(self.other_entity,self.owner))
            conn.execute("update billing.customers set payment_terms=null where entity_id=%s",(self.other_entity,))
            conn.execute("update billing.entities set default_terms='Au comptant' where id=%s",(self.other_entity,))
        with self.as_user() as conn:
            self.save(conn,doc,cmd=command)
            self.save(conn,doc,cmd=command,entity=self.other_entity,client=self.other_client,kind="deposit")
            self.assertEqual(self.issue(conn,doc)["number"],"TEST-10000")
            second = value(conn,"select billing.issue_simulation(%s,%s,%s,1)",(self.other_entity,doc,uuid4()))
            self.assertEqual(second["number"],"TEST-10000")
            for entity, kind, terms in ((self.entity,"invoice","À réception"),(self.other_entity,"deposit","Au comptant")):
                bundle = value(conn,"select billing.export_entity(%s)",(entity,))
                self.assertEqual(len(bundle["documents"]),1)
                snapshot = bundle["documents"][0]["snapshot"]
                self.assertEqual((snapshot["kind"],snapshot["terms"]),(kind,terms))

    def test_credit_reference_and_terms(self):
        original,credit = uuid4(),uuid4()
        with self.as_user() as conn:
            self.save(conn,original)
            self.issue(conn,original)
            self.save(conn,credit,kind="credit",original=original,content={**self.content,"terms":"Virement sous 10 jours"})
            self.issue(conn,credit)
            data = value(conn,"select snapshot from billing.documents where id=%s",(credit,))
            self.assertEqual((data["kind"],data["original_number"],data["terms"]),("credit","TEST-10000","Virement sous 10 jours"))
        with self.assertRaisesRegex(psycopg.Error,"ORIGINAL_UNAVAILABLE"), self.as_user(self.other) as conn:
            self.save(conn,uuid4(),entity=self.other_entity,client=self.other_client,kind="credit",original=original)

    def test_tax_regimes_and_chronology(self):
        for regime,rate,accepted in [("standard","0",False),("training_exempt","20",False),("franchise","0",True),("training_exempt","0",True)]:
            with self.subTest(regime=regime,rate=rate):
                content = deepcopy(self.content)
                content["lines"][0].update(regime=regime,vat_rate=rate)
                doc = uuid4()
                with self.as_user() as conn:
                    self.save(conn,doc,content=content)
                if accepted:
                    with self.as_user() as conn:
                        self.issue(conn,doc)
                        self.assertEqual(value(conn,"select snapshot->'amounts'->>'tax' from billing.documents where id=%s",(doc,)),"0.00")
                else:
                    with self.assertRaisesRegex(psycopg.Error,"INVALID_TAX"), self.as_user() as conn:
                        self.issue(conn,doc)
        with self.pg.connect() as conn:
            conn.execute("update billing.series set last_issue_date=current_date+7 where entity_id=%s",(self.entity,))
        doc = uuid4()
        with self.as_user() as conn:
            self.save(conn,doc)
        with self.assertRaisesRegex(psycopg.Error,"CHRONOLOGY"), self.as_user() as conn:
            self.issue(conn,doc)

    def test_export_and_dump_restore(self):
        doc = uuid4()
        with self.as_user() as conn:
            self.save(conn,doc)
            self.issue(conn,doc)
            bundle = value(conn,"select billing.export_entity(%s)",(self.entity,))
            self.assertEqual([x["id"] for x in bundle["customers"]],[str(self.client)])
            self.assertEqual([x["id"] for x in bundle["documents"]],[str(doc)])
            archive = bundle["archives"][0]
            self.assertEqual(hashlib.sha256(base64.b64decode(archive["base64"])).hexdigest(),archive["sha256"])
        for uid,aal in ((self.owner,"aal1"),(self.editor,"aal2"),(self.other,"aal2")):
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.as_user(uid,aal=aal) as conn:
                value(conn,"select billing.export_entity(%s)",(self.entity,))
        dump = self.pg.base / "fixture.dump"
        self.pg.tool("pg_dump","-Fc","-f",dump,"postgres")
        self.pg.tool("createdb","billing_restored")
        self.pg.tool("pg_restore","--exit-on-error","-d","billing_restored",dump)
        with self.as_user(db="billing_restored") as conn:
            restored = value(conn,"select billing.export_entity(%s)",(self.entity,))
            for key in ("entity","series","customers","documents","events","archives","access_history"):
                self.assertEqual(bundle[key],restored[key])
            self.assertEqual(len(restored["exports"]),2)
        with self.as_user(self.other,db="billing_restored") as conn:
            self.assertEqual(value(conn,"select count(*) from billing.documents where id=%s",(doc,)),0)
