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
            self.assertEqual(value(conn,"select count(*) from pg_proc where pronamespace='billing'::regnamespace and proname not in ('sources','external_mission') and prosecdef and has_function_privilege('authenticated',oid,'execute') and (proowner <> 'billing_writer'::regrole or proconfig is null)"),0)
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

    def action(self,conn,doc,kind,data,command=None):
        return value(conn,"select billing_api.record_action(%s,%s,%s,%s,%s)",
                     (self.entity,doc,command or uuid4(),kind,Jsonb(data)))

    def test_manual_payments_claim_history_and_no_delivery(self):
        doc, payment = uuid4(), uuid4()
        entry={"amount":"14.10","method":"transfer","date":str(date.today()),"reference":"TEST"}
        with self.as_user() as conn:
            self.save(conn,doc)
            self.issue(conn,doc)
            self.action(conn,doc,"payment",entry,payment)
            self.action(conn,doc,"payment",entry,payment)
            self.assertEqual(value(conn,"select remaining from billing_api.balances where id=%s",(doc,)),20)
            self.action(conn,doc,"open_case",{"type":"safeguard","agent":"Mandataire fictif","claimed":"20","evidence":"TEST"})
            self.action(conn,doc,"case_action",{"note":"Créance déclarée"})
            evidence=uuid4()
            raw=base64.b64encode(b"%PDF-1.7 fictitious evidence").decode()
            value(conn,"select billing_api.store_evidence(%s,%s,%s,'preuve.pdf','application/pdf',%s)",(self.entity,doc,evidence,raw))
            self.assertEqual(value(conn,"select billing_api.fetch_evidence(%s,%s)",(self.entity,evidence)),raw)
            self.assertTrue(value(conn,"select suspended from billing_api.balances where id=%s",(doc,)))
        with self.as_user(self.other) as conn:
            self.assertIsNone(value(conn,"select billing_api.fetch_evidence(%s,%s)",(self.entity,evidence)))
        with self.assertRaisesRegex(psycopg.Error,"REMINDER_SUSPENDED"),self.as_user() as conn:
            self.action(conn,doc,"reminder",{"subject":"Test","body":"Texte","to":"client@example.invalid"})
        with self.as_user() as conn:
            self.action(conn,doc,"close_case",{"note":"Reprise des relances"})
            self.action(conn,doc,"reminder",{"subject":"Test","body":"Texte corrigé","to":"client@example.invalid"})
            self.action(conn,doc,"reverse",{"payment_id":str(payment),"reason":"Date de saisie erronée"})
            self.action(conn,doc,"payment",{**entry,"amount":"4.10","method":"card"})
            self.action(conn,doc,"payment",{**entry,"amount":"30.00","method":"cheque"})
            self.assertEqual(value(conn,"select remaining from billing_api.balances where id=%s",(doc,)),0)
            history=value(conn,"select billing.export_entity(%s)",(self.entity,))["actions"]
            self.assertEqual(len(history),8)
            self.assertEqual(next(h for h in history if h["kind"]=="reminder")["data"]["status"],"simulated")
        with self.assertRaises(psycopg.Error),self.as_user() as conn:
            self.action(conn,doc,"reverse",{"payment_id":str(payment),"reason":"Doublon"})
        with self.assertRaisesRegex(psycopg.Error,"INVALID_PAYMENT"),self.as_user() as conn:
            self.action(conn,doc,"payment",entry)

    def test_grouped_and_external_missions(self):
        personal,org_mission,external,org= [uuid4() for _ in range(4)]
        with self.pg.connect() as conn:
            tid=value(conn,"select id from trainers where user_id=%s",(self.owner,))
            for source in (personal,external):
                conn.execute("insert into trainer_personal_missions values(%s,%s,%s,'Atelier','Titre','Client','day',100,'[]','confirmed')",
                             (source,self.owner,tid))
            conn.execute("insert into organizations values(%s,'OF fictif')",(org,))
            conn.execute("insert into missions values(%s,%s,'Secourisme','Mission',200)",(org_mission,org))
            conn.execute("insert into mission_formateurs values(%s,%s,'affecte')",(org_mission,tid))
        sources=[{"origin":"personal","id":str(personal),"allocation":"partial"},{"origin":"organization","id":str(org_mission),"allocation":"final"}]
        doc=uuid4()
        with self.as_user() as conn:
            self.save(conn,doc,content={**self.content,"missions":sources})
            self.issue(conn,doc)
            self.assertEqual(value(conn,"select count(*) from billing_api.mission_options(%s) where billing_state<>'available'",(self.entity,)),2)
            cmd=uuid4()
            for _ in range(2):
                value(conn,"select billing_api.mark_external(%s,%s,'personal',%s,'Externe-test')",(self.entity,cmd,external))
        with self.assertRaisesRegex(psycopg.Error,"MISSION_UNAVAILABLE"),self.as_user() as conn:
            self.save(conn,uuid4(),content={**self.content,"missions":[sources[1]]})
        with self.assertRaisesRegex(psycopg.Error,"MISSION_UNAVAILABLE"),self.as_user(self.other) as conn:
            self.save(conn,uuid4(),entity=self.other_entity,client=self.other_client,content={**self.content,"missions":[sources[0]]})
        with self.as_user() as conn:
            final=uuid4()
            self.save(conn,final,content={**self.content,"missions":[{**sources[0],"allocation":"final"}]})
            self.issue(conn,final)
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select cout_formateur from missions where id=%s",(org_mission,)),200)

    def test_applied_deposit_credit_and_replacement(self):
        deposit,final,credit,replacement=[uuid4() for _ in range(4)]
        self.content["lines"][0].update(quantity="1",unit_price="100",discount_pct="0")
        with self.as_user() as conn:
            self.save(conn,deposit,kind="deposit")
            self.issue(conn,deposit)
            self.action(conn,deposit,"payment",{"amount":"120.00","method":"cash","date":str(date.today())})
            larger=deepcopy(self.content)
            larger["lines"].append(deepcopy(larger["lines"][0]))
            self.save(conn,final,content={**larger,"deposits":[str(deposit)]})
            self.issue(conn,final)
            balance=value(conn,"select gross from billing_api.balances where id=%s",(final,))
            self.assertEqual(str(balance),"120.00")
            self.save(conn,credit,kind="credit",original=final)
            self.issue(conn,credit)
            self.assertEqual(value(conn,"select remaining from billing_api.balances where id=%s",(final,)),0)
            self.save(conn,replacement,kind="correction",original=final)
            self.issue(conn,replacement)
        with self.assertRaisesRegex(psycopg.Error,"CREDIT_LIMIT"), self.as_user() as conn:
            extra=uuid4()
            self.save(conn,extra,kind="credit",original=final)
            self.issue(conn,extra)

    def test_customer_and_settings_permissions(self):
        customer=uuid4()
        body={"id":str(customer),"name":"Client simulation","address":"Rue test","revision":0,"email":"test@example.invalid"}
        with self.as_user(self.editor) as conn:
            self.action(conn,None,"customer",body)
            self.action(conn,None,"customer",{**body,"revision":1,"terms":"Paiement sous 12 jours","days":12})
        with self.assertRaisesRegex(psycopg.Error,"REVISION_CONFLICT"), self.as_user() as conn:
            self.action(conn,None,"customer",body)
        settings={"name":"Société test","address":"Adresse","terms":"15 jours","days":15,"revision":1,"regime":"franchise"}
        with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.as_user(self.editor) as conn:
            self.action(conn,None,"settings",settings)
        with self.as_user() as conn:
            self.action(conn,None,"settings",settings)
            self.assertEqual(value(conn,"select tax_regime from billing_api.settings where id=%s",(self.entity,)),"franchise")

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
