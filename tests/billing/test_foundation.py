"""Run with python -m unittest discover -s tests/billing -v."""
import base64
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import date, timedelta
from decimal import Decimal
import hashlib
import json
from threading import Barrier
import unittest
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb
from cluster import Cluster, store_fixture_pdf, set_pilot, DDL


def value(conn, sql, args=()):
    return conn.execute(sql, args).fetchone()[0]


def payment_digest(day,parts):
    return hashlib.sha256(f"fr:212|EUR|MEN|{day}|{parts}".encode()).hexdigest()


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
                conn.execute("""update billing.entities set print_identity='{"status":"ei","civil_name":"Alice Exemple"}',
                    vat_number='FR00000000001',recovery_notice='Indemnité de recouvrement 40 €',
                    discount_notice='Sans escompte',penalty_notice='Taux BCE majoré de 10 points' where id=%s""",(entity,))
                conn.execute("insert into billing.series values (%s,'TEST-',9999,current_date-1)",(entity,))
            for entity, kind, uid, permission in [
                (self.entity,"trainer",self.owner,"owner"), (self.entity,"trainer",self.reader,"reader"),
                (self.entity,"trainer",self.editor,"editor"), (self.other_entity,"trainer",self.other,"owner"),
                (self.of_entity,"organization",self.owner,"owner"), (self.entity,"trainer",self.of,"editor")]:
                conn.execute("insert into billing.memberships values (%s,%s,%s,%s)",(entity,kind,uid,permission))
            for entity,client in ((self.entity,self.client),(self.other_entity,self.other_client)):
                conn.execute("insert into billing.customers values (%s,%s,'Client fictif','Rue du test',null,'À réception')",
                             (entity,client))
            set_pilot(conn,self.owner,self.reader,self.editor,self.other)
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

    def test_review_and_issue_agree_after_party_changes(self):
        doc, command = uuid4(), uuid4()
        draft = deepcopy(self.content)
        draft.update(requires_order=True, reference="BC-EXEMPLE")
        draft["lines"][0].update(quantity="1", unit_price="151", discount_pct="0")
        review = "select billing_api.review_invoice(%s,%s,'invoice',null,%s)"
        args = (self.entity, self.client, Jsonb(draft))
        with self.as_user() as conn:
            self.save(conn, doc, content=draft)
            self.assertEqual(value(conn, review, args), [])
        with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.as_user(self.other) as conn:
            value(conn, review, args)
        with self.pg.connect() as conn:
            conn.execute("update billing.entities set vat_number='' where id=%s", (self.entity,))
        with self.as_user() as conn:
            self.assertEqual(value(conn, review, args), ["issuer_vat"])
        with self.assertRaisesRegex(psycopg.Error, "BILLING_MISSING_MENTIONS") as error, self.as_user() as conn:
            self.issue(conn, doc, cmd=command)
        self.assertEqual(json.loads(error.exception.diag.message_detail), ["issuer_vat"])
        with self.pg.connect() as conn:
            self.assertEqual(value(conn, "select status from billing.documents where id=%s", (doc,)), "draft")
            self.assertEqual(value(conn, "select last_value from billing.series where entity_id=%s", (self.entity,)), 9999)
            self.assertEqual(value(conn, "select count(*) from billing.archives where document_id=%s", (doc,)), 0)
            conn.execute("update billing.entities set vat_number='FR00000000001' where id=%s", (self.entity,))
        with self.as_user() as conn:
            self.assertEqual(self.issue(conn, doc, cmd=command)["number"], "TEST-10000")

    def test_conditional_review_uses_net_and_buyer_type(self):
        draft = deepcopy(self.content)
        draft.update(requires_order=True, requires_nda=True)
        line = draft["lines"][0]
        line.update(quantity="1", unit_price="300", discount_pct="50")
        def review():
            with self.as_user() as conn:
                return set(value(conn, "select billing_api.review_invoice(%s,%s,'invoice',null,%s)",
                                 (self.entity, self.client, Jsonb(draft))))
        with self.pg.connect() as conn:
            conn.execute("update billing.entities set vat_number='', penalty_notice='' where id=%s", (self.entity,))
            conn.execute("update billing.customers set category='business' where id=%s", (self.client,))
        self.assertEqual(review(), {"penalty", "order_reference", "issuer_nda"})
        line["unit_price"] = "300.02"
        self.assertIn("issuer_vat", review())
        with self.pg.connect() as conn:
            conn.execute("update billing.customers set category='individual' where id=%s", (self.client,))
        line.update(nature="service", regime="training_exempt", vat_rate="0")
        self.assertEqual(review(), {"issuer_certificate", "order_reference", "issuer_nda"})
        draft.update(reference="BC-EXEMPLE", requires_nda=False)
        self.assertEqual(review(), {"issuer_certificate"})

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

    def test_private_pilot_capacity_and_default_deny(self):
        extra,overflow=uuid4(),uuid4()
        with self.pg.connect() as conn:
            for uid in (extra,overflow):
                conn.execute("insert into auth.users values (%s)",(uid,))
                conn.execute("insert into public.trainers values (%s,%s)",(uuid4(),uid))
                conn.execute("insert into billing.memberships values (%s,'trainer',%s,'owner')",(self.entity,uid))
            conn.execute("insert into billing.pilot_seats(slot,user_id) values(5,%s)",(extra,))
            with self.assertRaises(psycopg.errors.CheckViolation),conn.transaction():
                conn.execute("insert into billing.pilot_seats values(6,%s,true)",(overflow,))
            with self.assertRaises(psycopg.errors.UniqueViolation),conn.transaction():
                conn.execute("insert into billing.pilot_seats values(5,%s,true)",(overflow,))
        def visible(user):
            with self.as_user(user) as conn:
                return conn.execute("select entity_id from billing_api.pilot_access").fetchall()
        self.assertEqual(visible(extra),[])
        self.assertEqual(visible(overflow),[])
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=true where slot=5")
        self.assertEqual(visible(extra),[(self.entity,)])
        with self.as_user(extra) as conn:
            self.assertEqual(conn.execute("select user_id from billing.pilot_seats").fetchall(),[(extra,)])
            for query in ("update billing.pilot_control set enabled=true",
                          "delete from billing.pilot_seats","select slot from billing.pilot_seats"):
                with self.assertRaises(psycopg.errors.InsufficientPrivilege),conn.transaction():
                    conn.execute(query)
        with self.pg.connect() as conn:
            conn.execute("delete from billing.pilot_control")
        self.assertEqual(visible(self.owner),[])
        with self.pg.connect() as conn:
            conn.execute("insert into billing.pilot_control default values")
        self.assertEqual(visible(extra),[])
        with self.pg.connect() as conn:
            conn.execute("delete from billing.pilot_seats")
            conn.execute("update billing.pilot_control set enabled=true")
        self.assertEqual(visible(self.owner),[])

    def test_private_pilot_revoke_blocks_missions_and_frozen_files(self):
        doc,mission,proof=uuid4(),uuid4(),uuid4()
        with self.pg.connect() as conn:
            trainer=value(conn,"select id from trainers where user_id=%s",(self.owner,))
            conn.execute("""insert into trainer_personal_missions(id,owner_user_id,trainer_id,formation,title,client_name,
                fee,fee_unit,dates,status) values(%s,%s,%s,'Atelier','Essai','Client',200,'day','[]','confirmed')""",
                (mission,self.owner,trainer))
        lookup="select count(*) from billing_api.mission_options(%s,%s)"
        with self.as_user() as conn:
            self.assertEqual(value(conn,lookup,(self.entity,mission)),1)
            self.save(conn,doc)
            self.issue(conn,doc)
            self.action(conn,doc,"open_case",{"type":"dispute"})
            raw=base64.b64encode(b"%PDF-1.7 preuve privee").decode()
            store_fixture_pdf(conn, self.entity, doc, proof, raw)
            with self.pg.connect() as operator:
                operator.execute("update billing.pilot_seats set enabled=false where user_id=%s",(self.owner,))
            self.assertEqual(value(conn,lookup,(self.entity,mission)),0)
            self.assertIsNone(value(conn,"select billing_api.fetch_evidence(%s,%s)",(self.entity,proof)))
            self.assertIsNone(value(conn,"select billing_api.evidence_authority(%s,%s,%s)",(self.entity,doc,proof)))
            self.assertIsNone(value(conn,"select billing_api.document(%s,%s)",(self.entity,doc)))
            self.assertIsNone(value(conn,"select billing_api.delivery(%s,%s)",(self.entity,doc)))
            for table in ("history","balances","invoice_list","bank_summary","evidence_list","settings","my_entities"):
                self.assertEqual(value(conn,"select count(*) from billing_api."+table),0,table)
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),conn.transaction():
                self.save(conn,uuid4())
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),conn.transaction():
                self.action(conn,doc,"payment",{"amount":"5","date":str(date.today()),"method":"card"})
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),conn.transaction():
                value(conn,"select billing.external_mission(%s,%s,'personal',%s,'TEST')",(self.entity,uuid4(),mission))
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),conn.transaction():
                value(conn,"select billing_api.export_entity(%s)",(self.entity,))
        with self.as_user(self.reader) as conn:
            self.assertEqual(value(conn,"select count(*) from billing_api.invoice_list"),1)
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=true where user_id=%s",(self.owner,))
        with self.as_user() as conn:
            self.assertEqual(value(conn,"select billing_api.fetch_evidence(%s,%s)",(self.entity,proof)),raw)
            self.assertEqual(value(conn,"select count(*) from billing_api.invoice_list"),1)

    def test_private_grants_and_provisioning(self):
        for role in ("authenticated","billing_writer"):
            with self.pg.connect() as conn:
                for col in ("entity_id","document_id","complete","run_id","more_expected","checked_through"):
                    self.assertEqual(value(conn,"select has_column_privilege(%s,'billing.sandbox_syncs',%s,'SELECT')",
                                           (role,col)),col in ("entity_id","document_id","complete"))
                self.assertFalse(value(conn,"select has_table_privilege(%s,'billing.sandbox_syncs','INSERT,UPDATE,DELETE')",
                                       (role,)))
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

    def test_print_identity_permissions_and_frozen_logo(self):
        doc, cmd = uuid4(), uuid4()
        profile = {"status":"ei", "civil_name":"Alice Exemple", "logo":{"w":1,"h":1,"rgb":"AQID"}}
        with self.as_user() as conn:
            revision = value(conn,"select revision from billing_api.settings where id=%s",(self.entity,))
        settings = {"name":"Atelier test","address":"Rue test","terms":"30 jours","days":30,
                    "regime":"standard","revision":revision,"print_identity":profile}
        for user, aal in [(self.editor,"aal2"),(self.owner,"aal1")]:
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.as_user(user,aal=aal) as conn:
                self.action(conn,None,"settings",settings)
        with self.assertRaisesRegex(psycopg.Error,"BILLING_PRINT_IDENTITY"), self.as_user() as conn:
            self.action(conn,None,"settings",{**settings,"print_identity":{**profile,"logo":{"w":320,"h":128,"rgb":"AQID"}}})
        shipping = {"street":"3 rue Exemple","postal":"77500","city":"Chelles","country":"FR"}
        content = {**self.content,"lines":[{**self.content["lines"][0],"nature":"goods"}],"ship_to":shipping,"buyer_office":"Siège fictif"}
        with self.as_user() as conn:
            self.action(conn,None,"settings",settings,cmd)
            self.action(conn,None,"settings",settings,cmd)
            self.save(conn,doc,content=content)
            self.issue(conn,doc)
            self.action(conn,None,"settings",{**settings,"revision":revision+1,"print_identity":{}})
            bundle=value(conn,"select billing.export_entity(%s)",(self.entity,))
            snapshot=bundle["documents"][0]["snapshot"]
            self.assertEqual(snapshot["print_layout"],2)
            self.assertEqual(snapshot["seller"]["print_identity"],profile)
            self.assertEqual(snapshot["ship_to"],shipping)
            self.assertEqual(snapshot["buyer"]["office"],"Siège fictif")
            self.assertEqual(bundle["entity"]["print_identity"],{})
            self.assertEqual(json.loads(base64.b64decode(bundle["archives"][0]["base64"])),snapshot)

    def test_client_payment_delay_zero_then_default_and_invoice_override(self):
        client = uuid4()
        with self.as_user() as conn:
            def set_delay(revision, days, terms):
                self.action(conn, None, "customer", {"id": str(client), "revision": revision,
                    "name": "Lina Moreau", "address": "Rue de la recette", "days": days, "terms": terms})

            def bill(manual=None):
                doc = uuid4()
                data = dict(self.content, due_auto=manual is None, due_date=manual or "2020-01-01")
                self.save(conn, doc, client=client, content=data)
                self.issue(conn, doc)
                return value(conn, "select snapshot from billing.documents where id=%s", (doc,))

            set_delay(0, "0", "À réception")
            immediate = bill()
            self.assertEqual(immediate["due_date"], immediate["issued_on"])
            self.assertEqual(immediate["terms"], "À réception")
            set_delay(1, "", "")
            inherited = bill()
            day = date.fromisoformat(inherited["issued_on"])
            self.assertEqual(inherited["due_date"], str(day + timedelta(days=30)))
            self.assertEqual(inherited["terms"], "Virement à 30 jours")
            manual = str(day + timedelta(days=5))
            self.assertEqual(bill(manual)["due_date"], manual)
            self.assertEqual(bill()["due_date"], inherited["due_date"])

    def test_service_period_and_inherited_customer_clauses(self):
        doc, customer = uuid4(), uuid4()
        start = str(date.today()-timedelta(days=2))
        with self.as_user() as conn:
            self.action(conn,None,"customer",{"id":str(customer),"revision":0,"name":"Atelier fictif",
                "address":"Rue test","days":15,"discount_notice":"Escompte client","penalty_notice":"Pénalités client"})
            self.save(conn,doc,client=customer,content={**self.content,"service_start":start,"due_auto":True,
                "due_date":"2020-01-01","discount_notice":"Escompte sur cette pièce","service_framework":"other",
                "framework_label":"Animation en partenariat","framework_profile":"ordinary"})
            self.issue(conn,doc)
            s=value(conn,"select snapshot from billing.documents where id=%s",(doc,))
            self.assertEqual(date.fromisoformat(s["due_date"]),date.fromisoformat(s["issued_on"])+timedelta(days=15))
            self.assertEqual((s["service_start"],s["penalty_notice"],s["discount_notice"]),
                             (start,"Pénalités client","Escompte sur cette pièce"))
            self.assertEqual((s["framework_label"],s["electronic_framework"]),("Animation en partenariat","ordinary"))
        with self.assertRaisesRegex(psycopg.Error,"DATES_REQUIRED"), self.as_user() as conn:
            doc=uuid4()
            self.save(conn,doc,content={**self.content,"service_start":str(date.today()+timedelta(days=2))})
            self.issue(conn,doc)

    def test_reminder_uses_visible_history_and_amount(self):
        doc,first,second=uuid4(),uuid4(),uuid4()
        request={"previous_reminder":None,"expected_remaining":"34.10","subject":"Suivi","body":"Exemple","to":"client@example.invalid"}
        with self.as_user() as conn:
            self.save(conn,doc)
            self.issue(conn,doc)
            with self.assertRaisesRegex(psycopg.Error,"INVALID_REMINDER"),conn.transaction():
                self.action(conn,doc,"reminder",dict(request,subject="Suivi\nAutre ligne"))
            self.assertEqual(self.action(conn,doc,"reminder",request,first),first)
            self.assertEqual(self.action(conn,doc,"reminder",request,first),first)
            with self.assertRaisesRegex(psycopg.Error,"REMINDER_CHANGED"),conn.transaction():
                self.action(conn,doc,"reminder",request,second)
            request["previous_reminder"]=str(first)
            self.action(conn,doc,"payment",{"amount":"4.10","method":"transfer","date":str(date.today())})
            with self.assertRaisesRegex(psycopg.Error,"REMINDER_CHANGED"),conn.transaction():
                self.action(conn,doc,"reminder",request,second)
            request["expected_remaining"]="30.00"
            request["acknowledged_recent_reminder"]=str(first)
            self.assertEqual(self.action(conn,doc,"reminder",request,second),second)
            self.action(conn,doc,"payment",{"amount":"30.00","method":"transfer","date":str(date.today())})
            with self.assertRaisesRegex(psycopg.Error,"REMINDER_SUSPENDED"),conn.transaction():
                self.action(conn,doc,"reminder",dict(request,previous_reminder=str(second)))
            self.assertEqual(value(conn,"select count(*) from billing_api.history where entity_id=%s and kind='reminder'",(self.entity,)),2)
            self.assertEqual(value(conn,"select count(*) from billing.dispatches where entity_id=%s",(self.entity,)),0)

    def test_recent_reminder_requires_exact_review_and_never_dispatches(self):
        doc, first, second = uuid4(), uuid4(), uuid4()
        entry = {"previous_reminder": None, "expected_remaining": "34.10", "subject": "Suivi", "body": "Exemple", "to": "client@example.invalid"}
        with self.as_user() as conn:
            self.save(conn, doc)
            self.issue(conn, doc)
            for address in ["a@example.invalid,b@example.invalid", "a@example.invalid;b@example.invalid", "<a@example.invalid>"]:
                with self.assertRaisesRegex(psycopg.Error, "INVALID_REMINDER"), conn.transaction():
                    self.action(conn, doc, "reminder", {**entry, "to": address})
            self.action(conn, doc, "reminder", entry, first)
            review = {**entry, "previous_reminder": str(first)}
            for acknowledgement in [None, str(uuid4()), True]:
                with self.assertRaisesRegex(psycopg.Error, "REMINDER_RECENT"), conn.transaction():
                    self.action(conn, doc, "reminder", {**review, "acknowledged_recent_reminder": acknowledgement}, second)
            review["acknowledged_recent_reminder"] = str(first)
            self.action(conn, doc, "reminder", review, second)
            # Acknowledging the old entry does not acknowledge the new one.
            with self.assertRaisesRegex(psycopg.Error, "REMINDER_RECENT"), conn.transaction():
                self.action(conn, doc, "reminder", {**review, "previous_reminder": str(second)})
            self.action(conn, doc, "open_case", {"type": "dispute"})
            # Lost acknowledgement of the exact old command remains replayable.
            self.assertEqual(self.action(conn, doc, "reminder", review, second), second)
            with self.assertRaisesRegex(psycopg.Error, "REMINDER_SUSPENDED"), conn.transaction():
                self.action(conn, doc, "reminder", {**review, "previous_reminder": str(second), "acknowledged_recent_reminder": str(second)})
            self.assertEqual(value(conn, "select count(*) from billing_api.history where entity_id=%s and document_id=%s and kind='reminder'", (self.entity,doc)), 2)
            self.assertEqual(value(conn, "select data->>'reviewed_reminder' from billing_api.history where entity_id=%s and id=%s", (self.entity,second)), str(first))
            self.assertEqual(value(conn, "select count(*) from billing.dispatches where entity_id=%s", (self.entity,)), 0)

    def test_reminder_review_is_serialized_between_two_tabs(self):
        doc = uuid4()
        entry = {"previous_reminder": None, "expected_remaining": "34.10", "subject": "Suivi", "body": "Exemple", "to": "client@example.invalid"}
        with self.as_user() as conn:
            self.save(conn, doc)
            self.issue(conn, doc)
        gate = Barrier(2)
        def submit(command):
            with self.as_user() as conn:
                gate.wait(timeout=10)
                try:
                    with conn.transaction():
                        return self.action(conn, doc, "reminder", entry, command)
                except psycopg.Error as error:
                    self.assertIn("REMINDER_CHANGED", str(error))
                    return None
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(submit, [uuid4(), uuid4()]))
        self.assertEqual(outcomes.count(None), 1)
        success = next(result for result in outcomes if result)
        with self.as_user() as conn:
            self.assertEqual(self.action(conn, doc, "reminder", entry, success), success)
            self.assertEqual(value(conn, "select count(*) from billing_api.history where entity_id=%s and document_id=%s and kind='reminder'", (self.entity,doc)), 1)

    def test_reminder_review_keeps_membership_and_actor_isolation(self):
        doc, command = uuid4(), uuid4()
        entry = {"previous_reminder": None, "expected_remaining": "34.10", "subject": "Suivi", "body": "Exemple", "to": "client@example.invalid"}
        with self.as_user() as conn:
            self.save(conn, doc)
            self.issue(conn, doc)
            self.action(conn, doc, "reminder", entry, command)
        for actor in [self.reader, self.other, self.admin]:
            with self.assertRaisesRegex(psycopg.Error, "ACCESS_DENIED"), self.as_user(actor) as conn:
                self.action(conn, doc, "reminder", entry, command)
        # An authorized co-editor still cannot replay another actor's command.
        with self.assertRaisesRegex(psycopg.Error, "COMMAND_CONFLICT"), self.as_user(self.editor) as conn:
            self.action(conn, doc, "reminder", entry, command)
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=false where user_id=%s", (self.owner,))
        with self.assertRaisesRegex(psycopg.Error, "ACCESS_DENIED"), self.as_user() as conn:
            self.action(conn, doc, "reminder", entry, command)

    def test_old_reminder_does_not_require_recent_acknowledgement(self):
        doc, previous = uuid4(), uuid4()
        entry = {"previous_reminder": str(previous), "expected_remaining": "34.10", "subject": "Suivi", "body": "Exemple", "to": "client@example.invalid"}
        with self.as_user() as conn:
            self.save(conn, doc)
            self.issue(conn, doc)
        # Seed an old immutable journal entry in the disposable fixture, never
        # alter an existing production/history row to make the test pass.
        with self.pg.connect() as conn:
            conn.execute("""insert into billing.actions(entity_id,id,document_id,kind,actor,at,data,digest)
                values(%s,%s,%s,'reminder',%s,clock_timestamp()-interval '25 hours',
                '{"status":"simulated","to":"client@example.invalid"}',decode('00','hex'))""",
                (self.entity,previous,doc,self.owner))
        with self.as_user() as conn:
            self.action(conn, doc, "reminder", entry)
            self.assertEqual(value(conn, "select count(*) from billing_api.history where entity_id=%s and document_id=%s and kind='reminder'", (self.entity,doc)), 2)

    def test_manual_payments_claim_history_and_no_delivery(self):
        doc, payment = uuid4(), uuid4()
        authority = "select billing_api.evidence_authority(%s,%s,%s)"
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
            store_fixture_pdf(conn, self.entity, doc, evidence, raw)
            self.assertEqual(value(conn,"select billing_api.fetch_evidence(%s,%s)",(self.entity,evidence)),raw)
            self.assertTrue(value(conn,"select suspended from billing_api.balances where id=%s",(doc,)))
            # The same command cannot be redirected, even to another open case.
            with conn.transaction(force_rollback=True):
                second = uuid4()
                self.save(conn, second)
                self.issue(conn, second)
                self.action(conn, second, "open_case", {"type": "dispute"})
                self.assertEqual(value(conn, authority, (self.entity, second, uuid4())), self.owner)
                self.assertIsNone(value(conn, authority, (self.entity, second, evidence)))
        with self.as_user(self.editor) as conn:
            self.assertEqual(value(conn, authority, (self.entity, doc, uuid4())), self.editor)
            self.assertIsNone(value(conn, authority, (self.entity, doc, evidence)))
        with self.as_user(self.other) as conn:
            self.assertIsNone(value(conn,"select billing_api.fetch_evidence(%s,%s)",(self.entity,evidence)))
        with self.assertRaisesRegex(psycopg.Error,"REMINDER_SUSPENDED"),self.as_user() as conn:
            self.action(conn,doc,"reminder",{"subject":"Test","body":"Texte","to":"client@example.invalid"})
        with self.as_user() as conn:
            self.action(conn,doc,"close_case",{"note":"Reprise des relances"})
            # A lost response remains replayable by the original actor after closure.
            self.assertEqual(value(conn, authority, (self.entity, doc, evidence)), self.owner)
            self.assertIsNone(value(conn, authority, (self.entity, doc, uuid4())))
            store_fixture_pdf(conn, self.entity, doc, evidence, raw)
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

    def test_directory_and_draft_deletion(self):
        contact, client, doc, cmd = (uuid4() for _ in range(4))
        with self.pg.connect() as conn:
            conn.execute("insert into public.trainer_availability_contacts(id,trainer_id,organization_name) select %s,id,'OF fictif' from trainers where user_id=%s",(contact,self.owner))
        payload=Jsonb({"id":str(client),"name":"OF fictif","revision":0,"address":"Rue test"})
        def link(conn):
            return value(conn,"select billing_api.save_contact_customer(%s,%s,%s,%s)",(self.entity,contact,cmd,payload))
        with self.as_user() as conn:
            self.assertEqual(link(conn),client)
            self.assertEqual(link(conn),client)
            self.assertEqual(value(conn,"select customer_id from billing_api.directory(%s)",(self.entity,)),client)
            self.save(conn,doc)
        for uid in (self.other,self.reader):
            with self.as_user(uid) as conn:
                self.assertEqual(value(conn,"select count(*) from billing_api.directory(%s)",(self.entity,)),0)
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(uid) as conn:
                link(conn)
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(uid) as conn:
                value(conn,"select billing_api.discard_draft(%s,%s,%s,1)",(self.entity,doc,uuid4()))
        with self.as_user() as conn:
            discard=uuid4()
            for _ in range(2):
                self.assertTrue(value(conn,"select billing_api.discard_draft(%s,%s,%s,1)",(self.entity,doc,discard))["discarded"])
            self.assertIsNone(value(conn,"select billing_api.document(%s,%s)",(self.entity,doc)))
            self.assertEqual(value(conn,"select count(*) from billing_api.invoice_list where id=%s",(doc,)),0)
            self.assertEqual(value(conn,"select billing_api.export_entity(%s)",(self.entity,))["documents"],[])
            issued=uuid4()
            self.save(conn,issued)
            self.issue(conn,issued)
            with self.assertRaisesRegex(psycopg.Error,"REVISION_CONFLICT"),conn.transaction():
                value(conn,"select billing_api.discard_draft(%s,%s,%s,2)",(self.entity,issued,uuid4()))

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
        with self.as_user(self.other) as conn:
            self.assertEqual(value(conn,"select count(*) from billing_api.mission_options_for_invoice(%s)",(self.entity,)),0)
        with self.as_user() as conn:
            self.assertEqual(value(conn,"select organization_id from billing_api.mission_options_for_invoice(%s) where mission_id=%s",(self.entity,org_mission)),org)
            self.assertIsNone(value(conn,"select organization_id from billing_api.mission_options_for_invoice(%s) where mission_id=%s",(self.entity,personal)))
        sources=[{"origin":"personal","id":str(personal),"allocation":"partial"},{"origin":"organization","id":str(org_mission),"allocation":"final"}]
        doc=uuid4()
        with self.as_user() as conn:
            self.save(conn,doc,content={**self.content,"missions":sources})
            self.assertEqual(value(conn,"select billing_api.draft_for_mission(%s,'organization',%s)",(self.entity,org_mission)),doc)
            with self.assertRaisesRegex(psycopg.Error,"MISSION_DRAFT_EXISTS"),conn.transaction():
                self.save(conn,uuid4(),content={**self.content,"missions":sources})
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

    def test_delivery_route_matrix(self):
        from copy import deepcopy
        seed={"seller":{"routing_address":"000000001"},"recovery_notice":"Clause test","penalty_notice":"Clause test","discount_notice":"Clause test",
              "fiscal":{"reform_group":"sme_micro","french_services":True,"training_certificate":False,
                        "tax_basis":"cash","fiscal_verified":True,"email_consent":True},
              "buyer":{"country":"FR","category":"business","email":"test@example.invalid","siren":"000000001","routing_address":"000000001"},
              "issued_on":"2027-09-01","amounts":{"vat_breakdown":{"a":{"regime":"standard"}}}}
        def route(conn, day="2027-09-01", regime="standard", buyer=None, fiscal=None):
            data=deepcopy(seed)
            data["issued_on"]=day
            data["fiscal"].update(fiscal or {})
            data["buyer"].update(buyer or {})
            data["amounts"]["vat_breakdown"]["a"]["regime"]=regime
            out=value(conn,"select billing.delivery_plan(%s)",(Jsonb(data),))
            return out["channel"],out["transactions"],out["payments"]
        with self.as_user() as conn:
            self.assertEqual(route(conn),("platform","none","by_rate"))
            self.assertEqual(route(conn,day="2027-08-31"),("email","none","none"))
            self.assertEqual(route(conn,day="2026-09-01",fiscal={"reform_group":"large_eti"}),("platform","none","by_rate"))
            self.assertEqual(route(conn,regime="franchise"),("platform","none","none"))
            self.assertEqual(route(conn,regime="training_exempt",fiscal={"training_certificate":True}),("email","none","none"))
            self.assertEqual(route(conn,regime="training_exempt")[0],"review")
            self.assertEqual(route(conn,buyer={"category":"individual"}),("email","b2c","by_rate"))
            self.assertEqual(route(conn,buyer={"category":"individual"},fiscal={"tax_basis":"debits","email_consent":False}),("manual","b2c","none"))
            self.assertEqual(route(conn,buyer={"category":"public"})[0],"chorus")
            self.assertEqual(route(conn,buyer={"country":"BE"}),("review","review","review"))
            self.assertEqual(route(conn,fiscal={"fiscal_verified":False})[0],"review")

    def test_directory_only_for_authorized_writers_and_synthetic_numbers(self):
        lookup="select billing_api.fixture_recipient_directory(%s,%s)"
        siren="000000010"
        with self.pg.connect() as conn:
            for entity,suffix in [(self.entity,"A"),(self.other_entity,"B")]:
                conn.execute("insert into billing.fixture_recipient_entries values(%s,%s,%s,true)",
                             (entity,siren,siren+"_"+suffix))
        for uid in (self.reader,self.other,self.of,self.admin):
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(uid) as conn:
                value(conn,lookup,(self.entity,siren))
        for uid in (self.editor,self.owner):
            with self.as_user(uid) as conn:
                payload=value(conn,lookup,(self.entity,siren))
                self.assertTrue(payload["known"] and payload["simulation"])
                self.assertEqual(payload["data"],[{"identifier":"0225:000000010_A","is_active":True,
                                                    "company":{"number":siren}}])
                self.assertEqual(value(conn,"select count(*) from billing.fixture_recipient_entries"),1)
                self.assertFalse(value(conn,lookup,(self.entity,"000000012"))["known"])
        with self.assertRaisesRegex(psycopg.Error,"FIXTURE_ONLY"),self.as_user() as conn:
            value(conn,lookup,(self.entity,"123456789"))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user() as conn:
            conn.execute("delete from billing.fixture_recipient_entries")
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=false where user_id=%s",(self.owner,))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user() as conn:
            value(conn,lookup,(self.entity,siren))

    def test_public_directory_example_allows_drafts_only_even_after_a_customer_edit(self):
        siren="853322915"
        address=siren+"_85332291500010"
        choice={"customer_id":str(self.client),"siren":siren,"address":siren}
        first={**self.content,"recipient_route":choice,"buyer_revision":1}
        updated={**first,"recipient_route":{**choice,"address":address}}
        review="select billing_api.review_invoice(%s,%s,'invoice',null,%s)"
        saved,plain,cmd=uuid4(),uuid4(),uuid4()
        with self.pg.connect() as conn:
            conn.execute("update billing.customers set siren=%s where entity_id=%s and id=%s",
                         (siren,self.entity,self.client))
        with self.as_user() as conn:
            self.save(conn,saved,content=first)
            receipt=self.save(conn,saved,cmd=cmd,revision=1,content=updated)
            self.assertEqual(receipt["revision"],2)
            self.save(conn,plain)
        def blocked(doc,revision,content):
            with self.assertRaisesRegex(psycopg.Error,"BILLING_DIRECTORY_EXAMPLE_ONLY"),self.as_user() as conn:
                value(conn,review,(self.entity,self.client,Jsonb(content)))
            with self.assertRaisesRegex(psycopg.Error,"BILLING_DIRECTORY_EXAMPLE_ONLY"),self.as_user() as conn:
                self.issue(conn,doc,revision=revision)
        blocked(saved,2,updated)
        blocked(plain,1,self.content)
        with self.pg.connect() as conn:
            # Even without the SIREN, leaving the public routing address is unsafe.
            conn.execute("update billing.customers set siren='000000011',routing_address=%s,revision=revision+1 where id=%s",
                         (address,self.client))
        blocked(plain,1,self.content)
        with self.pg.connect() as conn:
            conn.execute("update billing.customers set routing_address='' where id=%s",(self.client,))
        blocked(saved,2,updated)
        with self.as_user() as conn:
            # Replaying a committed save remains safe, but a fresh save of the
            # old choice is refused when the customer no longer matches.
            self.assertEqual(self.save(conn,saved,cmd=cmd,revision=1,content=updated),receipt)
        with self.assertRaisesRegex(psycopg.Error,"INVALID_DRAFT"),self.as_user() as conn:
            self.save(conn,saved,revision=2,content=updated)
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("select status,revision,number,snapshot,content from billing.documents where id=%s",
                                          (saved,)).fetchone(),("draft",2,None,None,updated))
            self.assertEqual(value(conn,"select last_value from billing.series where entity_id=%s",(self.entity,)),9999)
            for table in ("archives","dispatches","fixture_channels"):
                self.assertEqual(value(conn,"select count(*) from billing."+table+" where entity_id=%s",(self.entity,)),0)
        # Replacing the customer and clearing the example choice restores the
        # normal path. An issue retry must not consume another number.
        with self.as_user() as conn:
            self.save(conn,saved,revision=2,content=self.content)
            issue_cmd=uuid4()
            self.assertEqual(self.issue(conn,saved,cmd=issue_cmd,revision=3)["number"],"TEST-10000")
        with self.pg.connect() as conn:
            conn.execute("update billing.customers set siren=%s where id=%s",(siren,self.client))
        with self.as_user() as conn:
            self.assertEqual(self.issue(conn,saved,cmd=issue_cmd,revision=3)["number"],"TEST-10000")

    def test_public_directory_choice_requires_the_scoped_french_business(self):
        siren="853322915"
        route={"customer_id":str(self.client),"siren":siren,"address":siren}
        def refused(choice,client=None):
            content={**self.content,"recipient_route":choice}
            with self.assertRaisesRegex(psycopg.Error,"INVALID_DRAFT"),self.as_user() as conn:
                self.save(conn,uuid4(),client=client,content=content)
        with self.pg.connect() as conn:
            conn.execute("update billing.customers set siren=%s where id=%s",(siren,self.other_client))
        refused({**route,"customer_id":str(self.other_client)},self.other_client)
        for country,category,number in [("BE","business",siren),("FR","individual",siren),
                                         ("FR","public",siren),("FR","business","000000010"),
                                         ("FR","business","123456789"),("FR","business",siren)]:
            with self.pg.connect() as conn:
                conn.execute("update billing.customers set country=%s,category=%s,siren=%s where id=%s",
                             (country,category,number,self.client))
            if (country,category,number)!=("FR","business",siren):
                refused(route)
            if number=="123456789":
                refused({**route,"siren":number,"address":number})
        for patch in ({"address":siren+"_RePlYtO"},{"address":"0225:"+siren},{"address":"000000010"},
                      {"siren":"000000010","address":"000000010"},{"siren":int(siren)},
                      {"customer_id":str(self.other_client)},{"extra":True}):
            refused({**route,**patch})
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(self.reader) as conn:
            self.save(conn,uuid4(),content={**self.content,"recipient_route":route})
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select count(*) from billing.documents where entity_id=%s",(self.entity,)),0)

    def test_invoice_service_is_checked_again_and_frozen_per_document(self):
        from xml.etree import ElementTree as ET
        siren="000000010"
        addresses=[siren+"_COMPTA",siren+"_FORMATION"]
        review="select billing_api.review_invoice(%s,%s,'invoice',null,%s)"
        with self.pg.connect() as conn:
            conn.execute("update billing.entities set french_services=true,reform_group='large_eti',tax_basis='cash',routing_address=siren where id=%s",(self.entity,))
            conn.execute("update billing.customers set fiscal_verified=true,siren=%s,routing_address=%s where entity_id=%s",(siren,addresses[0],self.entity))
            for address in addresses:
                conn.execute("insert into billing.fixture_recipient_entries values(%s,%s,%s,true)",(self.entity,siren,address))
        def draft(address):
            return {**self.content,"recipient_route":{"customer_id":str(self.client),"siren":siren,"address":address}}
        with self.as_user() as conn:
            for bad in [self.content,draft(siren+"_AUTRE"),draft("0225:"+addresses[0])]:
                self.assertIn("buyer_service",value(conn,review,(self.entity,self.client,Jsonb(bad))))
            self.assertEqual(value(conn,review,(self.entity,self.client,Jsonb(draft(addresses[1])))),[])
        for bad in [{"customer_id":str(self.other_client)},{"address":10},{"unexpected":True}]:
            content=draft(addresses[0])
            content["recipient_route"].update(bad)
            with self.assertRaisesRegex(psycopg.Error,"INVALID_DRAFT"),self.as_user() as conn:
                self.save(conn,uuid4(),content=content)
        doc=uuid4()
        with self.as_user() as conn:
            self.save(conn,doc,content=draft(addresses[1]))
        for fault in ("inactive","changed"):
            with self.pg.connect() as conn:
                conn.execute("update billing.fixture_recipient_entries set active=%s where entity_id=%s and address=%s",
                             (fault!="inactive",self.entity,addresses[1]))
                conn.execute("update billing.customers set siren=%s where id=%s",("000000013" if fault=="changed" else siren,self.client))
            with self.assertRaisesRegex(psycopg.Error,"MISSING_MENTIONS"),self.as_user() as conn:
                self.issue(conn,doc)
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select last_value from billing.series where entity_id=%s",(self.entity,)),9999)
            self.assertEqual(value(conn,"select status from billing.documents where id=%s",(doc,)),"draft")
            conn.execute("update billing.customers set siren=%s where id=%s",(siren,self.client))
        for target,address in [(doc,addresses[1]),(uuid4(),addresses[0])]:
            with self.as_user() as conn:
                if target!=doc:
                    self.save(conn,target,content=draft(address))
                self.issue(conn,target)
            with self.pg.connect() as conn:
                xml=value(conn,"select billing.ubl(snapshot) from billing.documents where id=%s",(target,))
                node=ET.fromstring(xml).find("{*}AccountingCustomerParty/{*}Party/{*}EndpointID")
                self.assertEqual((node.get("schemeID"),node.text),("0225",address))
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select routing_address from billing.customers where id=%s",(self.client,)),addresses[0])
            self.assertEqual(value(conn,"select snapshot#>>'{buyer,routing_address}' from billing.documents where id=%s",(doc,)),addresses[1])
            self.assertEqual(value(conn,"select count(*) from billing.dispatches where entity_id=%s",(self.entity,)),0)

    def routing_fixture(self,registered=True):
        siren="000009821"
        target=siren+"_FORMATION"
        with self.pg.connect() as conn:
            conn.execute("""update billing.entities set french_services=true,reform_group='large_eti',
                         tax_basis='cash',routing_address=siren where id=%s""",(self.entity,))
            conn.execute("""update billing.customers set fiscal_verified=true,siren=%s,routing_address=%s
                         where entity_id=%s and id=%s""",(siren,target,self.entity,self.client))
            if registered:
                conn.execute("insert into billing.fixture_recipient_entries values(%s,%s,%s,true)",
                             (self.entity,siren,target))
        return siren,target

    def test_dispatch_checks_the_frozen_service_and_never_redirects(self):
        from xml.etree import ElementTree as ET
        siren,target=self.routing_fixture()
        other=siren+"_COMPTA"
        add="insert into billing.fixture_recipient_entries values(%s,%s,%s,true)"
        with self.pg.connect() as conn:
            conn.execute(add,(self.entity,siren,other))
            conn.execute(add,(self.other_entity,siren,target))
        doc=uuid4()
        args=(self.entity,doc)
        manual="select billing_api.fixture_handoff(%s,%s,%s,null,null)"
        auto="select billing_api.prepare_delivery(%s,%s,%s)"
        snapshot="select snapshot from billing.documents where entity_id=%s and id=%s"
        choice={"customer_id":str(self.client),"siren":siren,"address":target}
        with self.as_user() as conn:
            self.save(conn,doc,content={**self.content,"recipient_route":choice})
            self.issue(conn,doc)
        activate="update billing.fixture_recipient_entries set active=%s where entity_id=%s and address=%s"
        with self.pg.connect() as conn:
            before=value(conn,snapshot,args)
            self.assertIs(before["recipient_directory_verified"],True)
            conn.execute(activate,(False,self.entity,target))
            conn.execute("update billing.customers set routing_address=%s,revision=revision+1 where id=%s",
                         (other,self.client))
        for sql,params in [(manual,(*args,"reserve")),(auto,(*args,uuid4()))]:
            with self.assertRaisesRegex(psycopg.Error,"BILLING_RECIPIENT_INACTIVE"),self.as_user() as conn:
                value(conn,sql,params)
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,snapshot,args),before)
            self.assertEqual(value(conn,"select count(*) from billing.fixture_channels where entity_id=%s",(self.entity,)),0)
            self.assertEqual(value(conn,"select count(*) from billing.dispatches where entity_id=%s",(self.entity,)),0)
            self.assertEqual(value(conn,"select last_value from billing.series where entity_id=%s",(self.entity,)),10000)
            conn.execute(activate,(True,self.entity,target))
        with self.as_user() as conn:
            reserved=value(conn,manual,(*args,"reserve"))
            endpoint=ET.fromstring(reserved["xml"]).find("{*}AccountingCustomerParty/{*}Party/{*}EndpointID")
            self.assertEqual((endpoint.get("schemeID"),endpoint.text),("0225",target))
            self.assertNotIn(other,reserved["xml"])
            # The operator cannot deactivate the service until preparation commits.
            with self.assertRaises(psycopg.errors.LockNotAvailable),self.pg.connect() as operator:
                operator.execute("""select 1 from billing.fixture_recipient_entries
                                  where entity_id=%s and address=%s for update nowait""",(self.entity,target))
        with self.pg.connect() as conn:
            conn.execute(activate,(False,self.entity,target))
        with self.as_user() as conn:
            for action in ("reserve","status"):
                self.assertEqual(value(conn,manual,(*args,action)),reserved)
            declared=value(conn,"select billing_api.fixture_handoff(%s,%s,'confirm',%s,'TEST-REPRISE')",
                           (*args,reserved["issued"]))
            self.assertEqual(declared["phase"],"declared")

    def test_deleted_last_directory_entry_cannot_revert_to_a_manual_address(self):
        self.routing_fixture()
        doc=uuid4()
        with self.as_user() as conn:
            self.save(conn,doc)
            self.issue(conn,doc)
        with self.pg.connect() as conn:
            self.assertIs(value(conn,"select snapshot->'recipient_directory_verified' from billing.documents where id=%s",(doc,)),True)
            conn.execute("delete from billing.fixture_recipient_entries where entity_id=%s",(self.entity,))
        with self.assertRaisesRegex(psycopg.Error,"BILLING_RECIPIENT_INACTIVE"),self.as_user() as conn:
            value(conn,"select billing_api.prepare_delivery(%s,%s,%s)",(self.entity,doc,uuid4()))

    def test_first_sandbox_attempt_rechecks_address_but_reconciliation_does_not(self):
        _,target=self.routing_fixture()
        doc,reference=uuid4(),uuid4()
        args=(self.entity,doc)
        auto="select billing_api.prepare_delivery(%s,%s,%s)"
        claim="select billing.claim_sandbox_attempt(%s,%s,%s,%s,%s)"
        context="select billing.sandbox_dispatch_context(%s,%s)"
        activate="update billing.fixture_recipient_entries set active=%s where entity_id=%s and address=%s"
        with self.as_user() as conn:
            self.save(conn,doc)
            self.issue(conn,doc)
            prepared=value(conn,auto,(*args,uuid4()))
        with self.pg.connect() as conn:
            company=value(conn,"select coalesce(max(company_id),0)+1 from billing.sandbox_companies")
            conn.execute("insert into billing.sandbox_companies values(%s,%s)",(self.entity,company))
            conn.execute(activate,(False,self.entity,target))
            for role in ("anon","authenticated","service_role","billing_writer","billing_report_worker","billing_evidence_worker"):
                self.assertFalse(value(conn,"select has_function_privilege(%s,'billing.check_dispatch_recipient()','execute')",(role,)))
        attempt=(*args,company,prepared["sha256"],reference)
        with self.assertRaisesRegex(psycopg.Error,"BILLING_RECIPIENT_INACTIVE"),self.pg.connect() as conn:
            value(conn,claim,attempt)
        with self.as_user() as conn:
            self.assertEqual(value(conn,auto,(*args,uuid4()))["xml"],prepared["xml"])
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,context,args)["state"],"not_requested")
            conn.execute(activate,(True,self.entity,target))
            self.assertTrue(value(conn,claim,attempt))
        with self.pg.connect() as conn:
            conn.execute(activate,(False,self.entity,target))
            self.assertFalse(value(conn,claim,attempt))
            self.assertEqual(value(conn,context,args)["state"],"reconciliation_required")
            self.assertTrue(value(conn,"select billing.save_sandbox_receipt(%s,%s,%s,%s,%s,'submitted',%s)",
                                  (*args,company,reference,prepared["sha256"],7643)))
            self.assertEqual(value(conn,context,args)["state"],"submitted")
            self.assertEqual(value(conn,"select count(*) from billing.sandbox_attempts where entity_id=%s",(self.entity,)),1)

    def test_unmarked_snapshot_obeys_a_directory_added_after_issue(self):
        # Equivalent to an older snapshot without a directory marker or a service choice.
        siren,target=self.routing_fixture(registered=False)
        first,second=uuid4(),uuid4()
        auto="select billing_api.prepare_delivery(%s,%s,%s)"
        with self.as_user() as conn:
            for doc in (first,second):
                self.save(conn,doc)
                self.issue(conn,doc)
            self.assertIn(target,value(conn,auto,(self.entity,first,uuid4()))["xml"])
        with self.pg.connect() as conn:
            frozen=value(conn,"select snapshot from billing.documents where id=%s",(second,))
            self.assertNotIn("recipient_directory_verified",frozen)
            conn.execute("insert into billing.fixture_recipient_entries values(%s,%s,%s,false)",
                         (self.entity,siren,target))
        with self.assertRaisesRegex(psycopg.Error,"BILLING_RECIPIENT_INACTIVE"),self.as_user() as conn:
            value(conn,auto,(self.entity,second,uuid4()))

    def test_customer_changed_in_another_tab_before_numbering(self):
        doc=uuid4()
        review="select billing_api.review_invoice(%s,%s,'invoice',null,%s)"
        content={**self.content,"buyer_revision":1}
        with self.as_user() as conn:
            self.assertEqual(value(conn,review,(self.entity,self.client,Jsonb(content))),[])
            self.save(conn,doc,content=content)
        with self.pg.connect() as conn:
            conn.execute("update billing.customers set legal_name='Nom corrigé', revision=revision+1 where entity_id=%s and id=%s",
                         (self.entity,self.client))
        with self.assertRaisesRegex(psycopg.Error,"BILLING_BUYER_CHANGED"),self.as_user() as conn:
            value(conn,review,(self.entity,self.client,Jsonb(content)))
        with self.assertRaisesRegex(psycopg.Error,"BILLING_BUYER_CHANGED"),self.as_user() as conn:
            self.issue(conn,doc)
        for version in [0,None,1.5,True,"2"]:
            with self.assertRaisesRegex(psycopg.Error,"INVALID_DRAFT"),self.as_user() as conn:
                self.save(conn,uuid4(),content={**content,"buyer_revision":version})
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select last_value from billing.series where entity_id=%s",(self.entity,)),9999)
            self.assertEqual(value(conn,"select status from billing.documents where id=%s",(doc,)),"draft")
        with self.as_user() as conn:
            content["buyer_revision"]=2
            self.assertEqual(value(conn,review,(self.entity,self.client,Jsonb(content))),[])
            self.save(conn,doc,revision=1,content=content)
            result=self.issue(conn,doc,revision=2)
            self.assertEqual(result["number"],"TEST-10000")
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select snapshot#>>'{buyer,name}' from billing.documents where id=%s",(doc,)),"Nom corrigé")

    def test_recipient_suffix_and_case_in_disposable_directory(self):
        siren="000000010"
        insert="insert into billing.fixture_recipient_entries values(%s,%s,%s,true)"
        long=siren+"_"+"a"*100
        with self.pg.connect() as conn:
            conn.execute(insert,(self.entity,siren,long))
        with self.assertRaises(psycopg.errors.UniqueViolation),self.pg.connect() as conn:
            conn.execute(insert,(self.entity,siren,long.upper()))
        for suffix in ("x","_","_RePlYtO","_X.Y","_X-Y","_"+"a"*101):
            with self.assertRaises(psycopg.errors.CheckViolation),self.pg.connect() as conn:
                conn.execute(insert,(self.entity,siren,siren+suffix))
        with self.as_user() as conn:
            self.save(conn,uuid4(),content={**self.content,"recipient_route":{
                "customer_id":str(self.client),"siren":siren,"address":long}})
        with self.pg.connect() as conn:
            conn.execute("update billing.customers set siren=%s,routing_address=%s where id=%s",
                         ("000000012","000000012_REPLYTO",self.client))
            self.assertIsNone(value(conn,"""select billing.fixture_recipient_address(e,c,'{}'::jsonb)
                from billing.entities e join billing.customers c on e.id=c.entity_id where c.id=%s""",(self.client,)))

    def test_incomplete_platform_invoice_stays_in_draft(self):
        doc=uuid4()
        with self.pg.connect() as conn:
            conn.execute("update billing.entities set french_services=true,reform_group='large_eti' where id=%s",(self.entity,))
            conn.execute("update billing.customers set fiscal_verified=true,siren='000000002' where entity_id=%s",(self.entity,))
        with self.as_user() as conn:
            self.save(conn,doc)
        with self.assertRaisesRegex(psycopg.Error,"BILLING_MISSING_MENTIONS"),self.as_user() as conn:
            self.issue(conn,doc)
        with self.as_user() as conn:
            self.assertEqual(value(conn,"select status from billing.documents where entity_id=%s and id=%s",(self.entity,doc)),"draft")
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select last_value from billing.series where entity_id=%s",(self.entity,)),9999)

    def test_server_reporting_rebuilds_after_reversal_and_restart(self):
        from services.billing.report_worker import process_day, reserve, finish, calculate, run_local_worker
        from threading import Event
        doc = uuid4()
        today = str(date.today())
        day = str(date.today() - timedelta(days=2))
        with self.pg.connect() as conn:
            conn.execute("update billing.entities set french_services=true,reform_group='large_eti',tax_basis='cash' where id=%s",(self.entity,))
            conn.execute("update billing.customers set fiscal_verified=true,category='individual' where entity_id=%s",(self.entity,))
        with self.as_user() as conn:
            self.save(conn,doc)
        self.assertEqual(process_day(self.pg.connect,self.entity), "idle")
        with self.as_user() as conn:
            self.issue(conn,doc)
        stop = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            worker = pool.submit(run_local_worker,self.pg.connect,[self.entity],stop,1)
            try:
                for _ in range(100):
                    with self.as_user() as conn:
                        if value(conn,"select status from billing_api.reporting_status where entity_id=%s",(self.entity,))=="prepared":
                            break
                    stop.wait(0.05)
                else:
                    self.fail("worker did not prepare the invoice")
            finally:
                stop.set()
                worker.result()
        self.assertEqual(process_day(self.pg.connect,self.entity),"idle")
        payment = {"amount":"5.01","method":"transfer","date":day}
        with self.as_user() as conn:
            key = self.action(conn,doc,"payment",payment)
        self.assertEqual(process_day(self.pg.connect,self.other_entity),"idle")
        job = reserve(self.pg.connect,self.entity)
        self.assertEqual(job["day"],day)
        self.assertIsNone(reserve(self.pg.connect,self.entity))
        # A stopped worker leaves a lease. Only its successor can commit.
        with self.pg.connect() as conn:
            conn.execute("update billing.report_jobs set available_at=now()-interval '1 second' where entity_id=%s",(self.entity,))
        self.assertEqual(process_day(self.pg.connect,self.entity),"prepared")
        self.assertFalse(finish(self.pg.connect,job,calculate(job)))
        def history(conn):
            return conn.execute("""select revision, draft from billing.report_drafts
                where entity_id=%s and report_day=%s order by revision""",(self.entity,day)).fetchall()
        with self.pg.connect() as conn:
            self.assertEqual(history(conn)[0][1]["payment"]["subtotals"][0]["amount"],"5.01")
        with self.as_user() as conn:
            self.action(conn,doc,"reverse",{"payment_id":str(key),"reason":"Erreur de saisie"})
        self.assertEqual(process_day(self.pg.connect,self.entity),"review")
        with self.pg.connect() as conn:
            first, second = history(conn)
            self.assertEqual([first[0],second[0]],[1,2])
            self.assertIsNone(second[1]["payment"])
            self.assertFalse(second[1]["ready"])
            self.assertEqual(len(second[1]["review"]),1)
            self.assertEqual(value(conn,"select count(*) from billing.report_drafts where entity_id=%s and report_day=%s",(self.entity,today)),1)
            self.assertEqual(value(conn,"select count(*) from billing.dispatches where entity_id=%s",(self.entity,)),0)
        for role in ("authenticated","billing_report_worker","billing_evidence_worker","service_role","anon"):
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), self.pg.connect(role=role,user=self.owner) as conn:
                conn.execute("select * from billing.report_drafts")
        with self.as_user() as conn:
            backup = value(conn,"select billing.export_entity(%s)",(self.entity,))
            self.assertEqual(len(backup["report_drafts"]),3)
            self.assertEqual(len(backup["report_status"]),2)
            self.assertNotIn("lease",backup["report_status"][0])
            self.assertEqual(value(conn,"select count(*) from billing_api.reporting_status where entity_id=%s and status='review'",(self.entity,)),1)
        with self.as_user(self.other) as conn:
            self.assertEqual(value(conn,"select count(*) from billing_api.reporting_status where entity_id=%s",(self.entity,)),0)

    def test_server_reporting_atomicity_retry_concurrency(self):
        from services.billing.report_worker import process_day, reserve, finish, calculate
        from unittest.mock import patch
        doc = uuid4()
        with self.assertRaisesRegex(RuntimeError,'rollback'), self.as_user() as conn:
            self.save(conn,doc)
            self.issue(conn,doc)
            raise RuntimeError("rollback")
        self.assertIsNone(reserve(self.pg.connect,self.entity))
        with self.as_user() as conn:
            self.save(conn,doc)
            self.issue(conn,doc)
        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = list(pool.map(lambda _:reserve(self.pg.connect,self.entity),range(2)))
        self.assertEqual(jobs.count(None),1)
        stale = next(j for j in jobs if j)
        with self.as_user() as conn:
            self.action(conn,doc,"payment",{"amount":"5.01","method":"transfer","date":stale["day"]})
        self.assertFalse(finish(self.pg.connect,stale,calculate(stale)))
        with patch("services.billing.report_worker.calculate",side_effect=ValueError("private data")):
            self.assertEqual(process_day(self.pg.connect,self.entity),"retry")
        self.assertIsNone(reserve(self.pg.connect,self.entity))
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select failures from billing.report_jobs where entity_id=%s",(self.entity,)),1)
            conn.execute("update billing.report_jobs set available_at=now()-interval '1 second' where entity_id=%s",(self.entity,))
        self.assertEqual(process_day(self.pg.connect,self.entity),"review")
        with self.as_user() as conn:
            self.assertEqual(value(conn,"select status from billing_api.reporting_status where entity_id=%s",(self.entity,)),"review")
        with self.pg.connect() as conn:
            self.assertEqual(value(conn,"select count(*) from billing.report_drafts where entity_id=%s",(self.entity,)),1)

    def test_cash_reporting_contributions_and_ledger(self):
        doc=uuid4()
        with self.pg.connect() as conn:
            conn.execute("update billing.entities set french_services=true,reform_group='large_eti',tax_basis='cash' where id=%s",(self.entity,))
            conn.execute("update billing.customers set fiscal_verified=true,category='individual',email_consent=true,billing_email='client@example.invalid' where entity_id=%s",(self.entity,))
        content=deepcopy(self.content)
        content["lines"].append(dict(content["lines"][0],vat_rate="10"))
        with self.as_user() as conn:
            self.save(conn,doc,content=content)
            self.issue(conn,doc)
            receipt=value(conn,"select billing_api.prepare_delivery(%s,%s,%s)",(self.entity,doc,uuid4()))
            self.assertEqual(receipt["plan"]["channel"],"email")
            self.assertIsNone(receipt["xml"])
            def pay(data):
                return value(conn,"select billing_api.record_action(%s,%s,%s,'payment',%s)",(self.entity,doc,uuid4(),Jsonb(data)))
            payment={"amount":"5.01","method":"transfer","date":str(date.today()),"rate_allocations":{"standard/20":"3.01","standard/10":"2.00"}}
            key=pay(payment)
            actual=value(conn,"select allocation from billing_api.report_contributions where entity_id=%s and source_id=%s",(self.entity,key))
            self.assertEqual(actual,payment["rate_allocations"])
            self.assertEqual(value(conn,"select count(*) from billing_api.report_contributions where entity_id=%s and document_id=%s",(self.entity,doc)),2)
            with self.assertRaisesRegex(psycopg.Error,"INVALID_PAYMENT_SPLIT"), conn.transaction():
                pay(dict(payment,rate_allocations={"standard/20":"1.00"}))
            value(conn,"select billing_api.record_action(%s,%s,%s,'reverse',%s)",(self.entity,doc,uuid4(),Jsonb({"payment_id":str(key),"reason":"Erreur fictive"})))
            self.assertEqual(value(conn,"select count(*) from billing_api.report_contributions where entity_id=%s and correction",(self.entity,)),1)
        with self.as_user(self.other) as conn:
            self.assertEqual(value(conn,"select count(*) from billing_api.report_contributions where entity_id=%s",(self.entity,)),0)
        with self.pg.connect() as conn:
            conn.execute("insert into billing.transmission_events values(%s,%s,'brevo-fixture','t1','delivered',now())",(self.entity,doc))
        with self.as_user() as conn:
            state=value(conn,"select billing_api.delivery(%s,%s)",(self.entity,doc))
            self.assertEqual(state["events"][0]["code"],"delivered")
            self.assertEqual(value(conn,"select paid from billing_api.balances where entity_id=%s and id=%s",(self.entity,doc)),0)

    def confirm_fixture_history(self,conn,doc,company,ref,remote,cursor):
        state=value(conn,"select billing.begin_sandbox_sync(%s,%s,%s,%s,%s)",
                   (self.entity,doc,company,ref,remote))
        self.assertEqual(state["afterId"],cursor)
        self.assertTrue(value(conn,"select billing.finish_sandbox_sync(%s,%s,%s,%s)",
                        (self.entity,doc,state["runId"],cursor)))

    def test_sandbox_payment_preview_requires_current_non_reversed_daily_report(self):
        from services.billing.report_worker import drain
        doc,reference=uuid4(),uuid4()
        day=str(date.today()-timedelta(days=1))
        with self.pg.connect() as conn:
            conn.execute("""update billing.entities set french_services=true,reform_group='large_eti',
                        tax_basis='cash',routing_address=siren where id=%s""",(self.entity,))
            conn.execute("""update billing.customers set fiscal_verified=true,siren='000000002',
                        routing_address='000000002' where entity_id=%s""",(self.entity,))
            company=value(conn,"select coalesce(max(company_id),0)+1 from billing.sandbox_companies")
            conn.execute("insert into billing.sandbox_companies values(%s,%s)",(self.entity,company))
        content=deepcopy(self.content)
        content["lines"].append(dict(content["lines"][0],vat_rate="5.5"))
        with self.as_user() as conn:
            self.save(conn,doc,content=content)
            self.issue(conn,doc)
            receipt=value(conn,"select billing_api.prepare_delivery(%s,%s,%s)",(self.entity,doc,uuid4()))
            pay=self.action(conn,doc,"payment",{"amount":"5.01","method":"transfer","date":day,
                                "rate_allocations":{"standard/20":"3.01","standard/5.5":"2.00"}})
        preview="select billing.preview_sandbox_payment(%s,%s,%s)"
        args=(self.entity,doc,pay)
        with self.pg.connect() as conn:
            self.assertIsNone(value(conn,preview,args))
            self.assertTrue(value(conn,"select billing.claim_sandbox_attempt(%s,%s,%s,%s,%s)",
                                  (self.entity,doc,company,receipt["sha256"],reference)))
            confirm="select billing.save_sandbox_receipt(%s,%s,%s,%s,%s,%s,%s)"
            proof=(self.entity,doc,company,reference,receipt["sha256"],"submitted",314)
            self.assertTrue(value(conn,confirm,proof))
            self.assertTrue(value(conn,confirm,proof))
            with self.assertRaisesRegex(psycopg.Error,"RECEIPT_CONFLICT"),conn.transaction():
                value(conn,confirm,proof[:5]+("rejected",None))
            self.assertIsNone(value(conn,preview,args))
            page={"companyId":company,"externalId":str(reference),"providerDocumentId":314,"afterId":0,
                  "events":[{"providerEventId":57,"code":"api:uploaded","occurredAt":"2026-12-10T10:00:00Z"}]}
            value(conn,"select billing.save_sandbox_page(%s,%s,%s)",(self.entity,doc,Jsonb(page)))
            self.assertIsNone(value(conn,preview,args))
        self.assertEqual(drain(self.pg.connect,self.entity),["prepared","prepared"])
        with self.pg.connect() as conn:
            self.assertIsNone(value(conn,preview,args))
            record="insert into billing.transmission_events values(%s,%s,'superpdp-sandbox',%s,%s,now())"
            with conn.transaction(force_rollback=True):
                conn.execute(record,(self.entity,doc,'58','api:validated'))
                self.assertIsNone(value(conn,preview,args))
                self.confirm_fixture_history(conn,doc,company,reference,314,58)
                equivalent=value(conn,preview,args)
                self.assertIsNotNone(equivalent)
            for i,code in enumerate(('fr:200','fr:201','fr:202','fr:203'),58):
                self.assertIsNone(value(conn,preview,args))
                conn.execute(record,(self.entity,doc,str(i),code))
                self.confirm_fixture_history(conn,doc,company,reference,314,i)
            draft=value(conn,preview,args)
            self.assertEqual(draft,equivalent)
            self.assertEqual(draft["invoice_id"],314)
            self.assertEqual(draft["status_code"],"fr:212")
            self.assertEqual(draft["details"][0]["reported_data"],[
                {"amount":"2.00","value_percent":"5.5","type_code":"MEN","currency_code":"EUR","date":day},
                {"amount":"3.01","value_percent":"20.0","type_code":"MEN","currency_code":"EUR","date":day}])
            self.assertEqual(value(conn,preview,args),draft)
            for parts,expected in [("550:200|2000:301","matched"),("550:201|2000:300","mismatch"),
                                   ("550:200|2000:302","mismatch")]:
                with self.subTest(parts=parts),conn.transaction(force_rollback=True):
                    conn.execute("""insert into billing.transmission_events values
                        (%s,%s,'superpdp-sandbox','62','fr:212',now(),%s)""",(self.entity,doc,payment_digest(day,parts)))
                    self.confirm_fixture_history(conn,doc,company,reference,314,62)
                    self.assertEqual(value(conn,"select billing.sandbox_payment_status(%s,%s)",(self.entity,doc)),expected)
                    self.assertIsNone(value(conn,preview,args))
            self.assertIsNone(value(conn,preview,(self.other_entity,doc,pay)))
            self.assertIsNone(value(conn,preview,(self.entity,uuid4(),pay)))
            self.assertEqual(value(conn,"select count(*) from billing.transmission_events where entity_id=%s",(self.entity,)),5)
            for blocking in ('fr:206','fr:207','fr:208','fr:210','fr:212','fr:213','fr:501',
                             'api:rejected','api:invalid','ppf:flow-1-rejected','ppf:refused','ppf:rejected',
                             'ppf:payment-received','ppf:payment-received-ack','ppf:payment-received-rejected'):
                with self.subTest(blocking=blocking),conn.transaction(force_rollback=True):
                    conn.execute("insert into billing.transmission_events values(%s,%s,'superpdp-sandbox','62',%s,now())",
                                 (self.entity,doc,blocking))
                    self.confirm_fixture_history(conn,doc,company,reference,314,62)
                    self.assertIsNone(value(conn,preview,args))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user() as conn:
            value(conn,preview,args)
        with self.as_user() as conn:
            self.action(conn,doc,"reverse",{"payment_id":str(pay),"reason":"Erreur de saisie"})
        with self.pg.connect() as conn:
            self.assertIsNone(value(conn,preview,args))
        self.assertEqual(drain(self.pg.connect,self.entity),["review"])
        with self.pg.connect() as conn:
            self.assertIsNone(value(conn,preview,args))

    def test_payment_balance_concurrent_forms_and_replay(self):
        doc=uuid4()
        content=deepcopy(self.content)
        content["lines"][0].update(quantity="1",unit_price="250.00",discount_pct="0")
        with self.as_user() as conn:
            self.save(conn,doc,content=content)
            self.issue(conn,doc)
        entry={"amount":"75.00","date":str(date.today()),"method":"transfer","expected_remaining":300}
        balance="select paid,remaining from billing_api.balances where entity_id=%s and id=%s"
        gate=Barrier(2)
        def submit(command):
            with self.as_user() as conn:
                gate.wait(timeout=10)
                try:
                    with conn.transaction():
                        return self.action(conn,doc,"payment",entry,command)
                except psycopg.Error as error:
                    self.assertIn("BALANCE_CHANGED",str(error))
                    return None
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes=list(pool.map(submit,[uuid4(),uuid4()]))
        self.assertEqual(outcomes.count(None),1)
        first=next(key for key in outcomes if key)
        with self.as_user() as conn:
            self.assertEqual(self.action(conn,doc,"payment",entry,first),first)
            self.assertEqual(conn.execute(balance,(self.entity,doc)).fetchone(),(75,225))
            other=self.action(conn,doc,"payment",{**entry,"expected_remaining":225,"amount":"45.00"})
            undo={"payment_id":str(first),"reason":"Correction de recette","expected_remaining":225}
            with self.assertRaisesRegex(psycopg.Error,"BALANCE_CHANGED"),conn.transaction():
                self.action(conn,doc,"reverse",undo)
            undo.update(expected_remaining=180)
            reversed_id=self.action(conn,doc,"reverse",undo)
            self.assertEqual(self.action(conn,doc,"reverse",undo,reversed_id),reversed_id)
            with self.assertRaisesRegex(psycopg.Error,"PAYMENT_REVERSED"),conn.transaction():
                self.action(conn,doc,"reverse",{**undo,"expected_remaining":255})
            self.assertEqual(conn.execute(balance,(self.entity,doc)).fetchone(),(45,255))
            self.assertNotEqual(first,other)
            self.assertEqual(value(conn,"select count(*) from billing.actions where entity_id=%s and document_id=%s",
                                   (self.entity,doc)),3)
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(self.reader) as conn:
            self.action(conn,doc,"reverse",{**undo,"payment_id":str(other),"expected_remaining":255})

    def test_sandbox_two_partial_receipts_replay_and_reverse_only_one(self):
        """Only local entries affect the balance. No event leaves this fixture."""
        from services.billing.report_worker import drain
        doc,reference=uuid4(),uuid4()
        day=str(date.today())
        with self.pg.connect() as conn:
            conn.execute("""update billing.entities set french_services=true,reform_group='large_eti',
                        tax_basis='cash',routing_address=siren where id=%s""",(self.entity,))
            conn.execute("""update billing.customers set fiscal_verified=true,siren='000000002',
                        routing_address='000000002' where entity_id=%s""",(self.entity,))
            company=value(conn,"select coalesce(max(company_id),0)+1 from billing.sandbox_companies")
            conn.execute("insert into billing.sandbox_companies values(%s,%s)",(self.entity,company))
        content=deepcopy(self.content)
        content["lines"][0].update(quantity="1",unit_price="250.00",discount_pct="0")
        balance="select paid,remaining from billing_api.balances where entity_id=%s and id=%s"
        preview="select billing.preview_sandbox_payment(%s,%s,%s)"
        with self.as_user() as conn:
            self.save(conn,doc,content=content)
            self.issue(conn,doc)
            receipt=value(conn,"select billing_api.prepare_delivery(%s,%s,%s)",(self.entity,doc,uuid4()))
            self.assertEqual(conn.execute(balance,(self.entity,doc)).fetchone(),(0,300))
        def append(conn,after,codes,run=None,more=False,digests=None):
            page={"companyId":company,"externalId":str(reference),"providerDocumentId":315,"afterId":after,
                  "events":[{"providerEventId":after+n,"code":code,"occurredAt":"2026-12-16T10:00:00Z"}
                            for n,code in enumerate(codes,1)]}
            if run is not None:
                page.update(runId=run,hasMore=more)
            if digests is not None:
                for event,digest in zip(page["events"],digests):
                    event["paymentDigest"]=digest
            return value(conn,"select billing.save_sandbox_page(%s,%s,%s)",(self.entity,doc,Jsonb(page)))
        def start(conn):
            return value(conn,"select billing.begin_sandbox_sync(%s,%s,%s,%s,%s)",
                         (self.entity,doc,company,reference,315))
        def finish(conn,run,cursor):
            return value(conn,"select billing.finish_sandbox_sync(%s,%s,%s,%s)",(self.entity,doc,run,cursor))
        with self.pg.connect() as conn:
            self.assertTrue(value(conn,"select billing.claim_sandbox_attempt(%s,%s,%s,%s,%s)",
                                  (self.entity,doc,company,receipt["sha256"],reference)))
            self.assertTrue(value(conn,"select billing.save_sandbox_receipt(%s,%s,%s,%s,%s,%s,%s)",
                                  (self.entity,doc,company,reference,receipt["sha256"],"submitted",315)))
            flow=['api:uploaded','fr:200','fr:201','fr:203','fr:202']
            for _ in range(2):
                self.assertEqual(append(conn,0,flow),5)
            self.confirm_fixture_history(conn,doc,company,reference,315,5)
        with self.as_user() as conn:
            data={"amount":"75.00","date":day,"method":"transfer"}
            command=uuid4()
            first=self.action(conn,doc,"payment",data,command)
            self.action(conn,doc,"payment",data,command)
            self.assertEqual(conn.execute(balance,(self.entity,doc)).fetchone(),(75,225))
            second=self.action(conn,doc,"payment",{**data,"amount":"45.00"})
            self.assertEqual(conn.execute(balance,(self.entity,doc)).fetchone(),(120,180))
        self.assertEqual(drain(self.pg.connect,self.entity),["prepared"])
        with self.pg.connect() as conn:
            for key,amount in [(first,"75.00"),(second,"45.00")]:
                # Missing details on fr:212 could report the whole invoice.
                self.assertEqual(value(conn,preview,(self.entity,doc,key)),{
                    "invoice_id":315,"status_code":"fr:212","details":[{"reported_data":[
                        {"amount":amount,"currency_code":"EUR","type_code":"MEN",
                         "value_percent":"20.0","date":day}]}]})
            # A previous success must not unlock an incomplete or superseded read.
            with conn.transaction(force_rollback=True):
                old=start(conn)
                self.assertIsNone(value(conn,preview,(self.entity,doc,first)))
                self.assertEqual(append(conn,5,['api:validated'],old["runId"],more=True),6)
                self.assertFalse(finish(conn,old["runId"],6))
                resumed=start(conn)
                self.assertEqual(resumed["afterId"],6)
                self.assertFalse(finish(conn,resumed["runId"],6))
                self.assertIsNone(value(conn,preview,(self.entity,doc,first)))
                with self.assertRaisesRegex(psycopg.Error,"STALE_SYNC"),conn.transaction():
                    append(conn,6,['fr:205'],old["runId"])
                self.assertEqual(append(conn,6,['fr:213'],resumed["runId"]),7)
                self.assertFalse(finish(conn,old["runId"],7))
                self.assertFalse(finish(conn,resumed["runId"],6))
                self.assertTrue(finish(conn,resumed["runId"],7))
                self.assertIsNone(value(conn,preview,(self.entity,doc,first)))
                self.assertEqual(conn.execute(balance,(self.entity,doc)).fetchone(),(120,180))
            for signal in ('fr:210','fr:213','ppf:rejected','ppf:refused','ppf:payment-received','fr:212'):
                with self.subTest(signal=signal),conn.transaction(force_rollback=True):
                    run=start(conn)["runId"]
                    self.assertEqual(append(conn,5,[signal],run),6)
                    self.assertTrue(finish(conn,run,6))
                    for key in (first,second):
                        self.assertIsNone(value(conn,preview,(self.entity,doc,key)))
                    self.assertEqual(conn.execute(balance,(self.entity,doc)).fetchone(),(120,180))
            self.assertIsNotNone(value(conn,preview,(self.entity,doc,first)))
            a,b=payment_digest(day,"2000:7500"),payment_digest(day,"2000:4500")
            check="select billing.sandbox_payment_status(%s,%s)"
            other_date=payment_digest(str(date.today()-timedelta(days=1)),"2000:7500")
            summaries={
                (a,b):{"matched":2},(b,a):{"matched":2},
                (a,):{"matched":1,"pending":1,"pending_amount":45},
                (b,):{"matched":1,"pending":1,"pending_amount":75},
                (a,b,other_date):{"matched":2,"unlinked":1},
            }
            for keys,expected in [([a,b],"matched"),([b,a],"matched"),([a,a],"ambiguous"),
                                  ([b],"mismatch"),([a,b,other_date],"mismatch"),
                                  ([a],"mismatch"),([a,None],"unavailable"),([other_date,b],"mismatch"),
                                  ([payment_digest(day,"2000:12000")],"mismatch"),
                                  ([payment_digest(day,"2000:30000")],"mismatch")]:
                with self.subTest(keys=keys),conn.transaction(force_rollback=True):
                    run=start(conn)["runId"]
                    cursor=append(conn,5,["fr:212"]*len(keys),run,digests=keys)
                    self.assertIsNone(value(conn,check,(self.entity,doc)))
                    self.assertEqual(append(conn,5,["fr:212"]*len(keys),run,digests=keys),cursor)
                    with self.assertRaisesRegex(psycopg.Error,"BILLING_SANDBOX_REPLAY"),conn.transaction():
                        append(conn,5,["fr:212"],run,digests=["0"*64])
                    self.assertTrue(finish(conn,run,cursor))
                    self.assertEqual(value(conn,check,(self.entity,doc)),expected)
                    result=value(conn,"select billing_api.delivery(%s,%s)",(self.entity,doc))
                    self.assertEqual(result["payment_summary"],summaries.get(tuple(keys)))
                    self.assertIsNone(result["payment_projection"])
                    self.assertNotIn(a,json.dumps(result))
                    self.assertNotIn(b,json.dumps(result))
                    self.assertEqual(conn.execute(balance,(self.entity,doc)).fetchone(),(120,180))
                    self.assertIsNone(value(conn,preview,(self.entity,doc,first)))
            for code,digest in [("fr:212","texte privé"),("fr:211",a),("fr:212",123)]:
                with self.assertRaisesRegex(psycopg.Error,"BILLING_SANDBOX_EVENT"),conn.transaction():
                    append(conn,5,[code],start(conn)["runId"],digests=[digest])
        with self.as_user() as conn:
            self.action(conn,doc,"reverse",{"payment_id":str(first),"reason":"Erreur de saisie"})
            self.assertEqual(conn.execute(balance,(self.entity,doc)).fetchone(),(45,255))
        self.assertEqual(drain(self.pg.connect,self.entity),["review"])
        with self.pg.connect() as conn:
            for key in (first,second):
                self.assertIsNone(value(conn,preview,(self.entity,doc,key)))
            draft=value(conn,"""select draft from billing.report_drafts where entity_id=%s and report_day=%s
                                 order by revision desc limit 1""",(self.entity,day))
            self.assertFalse(draft["ready"])
            self.assertEqual(len(draft["review"]),1)
            self.assertEqual([x["amount"] for row in draft["domestic"] for x in row["subtotals"]],["45.00"])
            # Compare the same two positive receipts after the local reversal.
            # No negative message may be inferred or sent by the reader.
            for keys in ([a,b],[b,a],[a,a],[a,None],[b],[a,b,other_date],[other_date,b]):
                with self.subTest(reversal=keys),conn.transaction(force_rollback=True):
                    run=start(conn)["runId"]
                    cursor=append(conn,5,["fr:212"]*len(keys),run,digests=keys)
                    delivery="select billing_api.delivery(%s,%s)"
                    self.assertIsNone(value(conn,delivery,(self.entity,doc))["payment_projection"])
                    self.assertTrue(finish(conn,run,cursor))
                    verified=value(conn,delivery,(self.entity,doc))
                    self.assertEqual(verified["payment_check"],"correction")
                    expected=[dict(cents=7500,day=day,cancelled=True),dict(cents=4500,day=day,cancelled=False)]
                    self.assertEqual(verified["payment_projection"],expected if keys in ([a,b],[b,a]) else None)
                    self.assertEqual(conn.execute(balance,(self.entity,doc)).fetchone(),(45,255))
                    self.assertIsNone(value(conn,preview,(self.entity,doc,first)))
                    self.assertNotIn(a,json.dumps(verified))
                    self.assertNotIn(b,json.dumps(verified))
            self.assertEqual(value(conn,"select count(*) from billing.transmission_events where entity_id=%s",
                                   (self.entity,)),5)
            self.assertEqual(value(conn,"select count(*) from billing.sandbox_attempts where entity_id=%s",
                                   (self.entity,)),1)

    def test_sandbox_payment_from_provider_to_trainer_never_changes_balance(self):
        import subprocess
        from cluster import ROOT
        doc=uuid4()
        day=str(date.today())
        with self.pg.connect() as conn:
            conn.execute("""update billing.entities set french_services=true,reform_group='large_eti',
                        tax_basis='cash',routing_address=siren where id=%s""",(self.entity,))
            conn.execute("""update billing.customers set fiscal_verified=true,siren='000000002',
                        routing_address='000000002' where entity_id=%s""",(self.entity,))
            company=value(conn,"select coalesce(max(company_id),0)+1 from billing.sandbox_companies")
            conn.execute("insert into billing.sandbox_companies values(%s,%s)",(self.entity,company))
        content=deepcopy(self.content)
        content["lines"][0].update(quantity="1",unit_price="250.00",discount_pct="0")
        delivery="select billing_api.delivery(%s,%s)"
        ids=(self.entity,doc)
        balance="select paid,remaining from billing_api.balances where entity_id=%s and id=%s"
        with self.as_user() as conn:
            self.save(conn,doc,content=content)
            self.issue(conn,doc)
            value(conn,"select billing_api.prepare_delivery(%s,%s,%s)",(*ids,uuid4()))
        payload={"entity":str(self.entity),"document":str(doc),"companyId":company,"mode":"payment","paymentDay":day}
        subprocess.run(["node","tests/billing/sandbox_trial.mjs"],cwd=ROOT,input=json.dumps(payload).encode(),
                       env=self.pg.env,check=True,timeout=30)
        with self.as_user() as conn:
            state=value(conn,delivery,ids)
            self.assertEqual(state["payment_check"],"missing")
            self.assertEqual(conn.execute(balance,ids).fetchone(),(0,300))
            entry={"amount":"75.00","date":day,"method":"transfer"}
            first=self.action(conn,doc,"payment",entry)
            self.assertEqual(value(conn,delivery,ids)["payment_check"],"matched")
            self.assertEqual(conn.execute(balance,ids).fetchone(),(75,225))
            with conn.transaction(force_rollback=True):
                self.action(conn,doc,"payment",entry)
                self.assertEqual(value(conn,delivery,ids)["payment_check"],"ambiguous")
            with conn.transaction(force_rollback=True):
                self.action(conn,doc,"payment",{**entry,"amount":"0.01"})
                self.assertEqual(value(conn,delivery,ids)["payment_check"],"mismatch")
            self.action(conn,doc,"reverse",{"payment_id":str(first),"reason":"Correction de recette"})
            self.assertEqual(value(conn,delivery,ids)["payment_check"],"correction")
            self.assertEqual(value(conn,delivery,ids)["payment_summary"],{"reversed":1,"reversed_amount":75})
            self.assertEqual(conn.execute(balance,ids).fetchone(),(0,300))
            archive=value(conn,"select billing.export_entity(%s)",(self.entity,))
            self.assertEqual(len(archive["transmission_events"]),6)
            self.assertEqual(len(archive["sandbox_attempts"]),1)
            for source in (state,archive):
                text=json.dumps(source)
                for disallowed in ("payment_digest","paymentDigest","NEVER_PERSIST_THIS_NOTE","reported_data",
                                   payment_digest(day,"2000:7500")):
                    self.assertNotIn(disallowed,text)
        with self.as_user(self.other) as conn:
            self.assertIsNone(value(conn,delivery,ids))
            self.assertIsNone(value(conn,"select billing.sandbox_payment_status(%s,%s)",ids))
            self.assertIsNone(value(conn,"select billing.sandbox_payment_review(%s,%s)",ids))

    def test_sandbox_routing_keeps_the_two_legal_identifiers(self):
        from xml.etree import ElementTree as ET
        import os
        # The test company numbers and their electronic addresses are distinct.
        # Database IDs below are local examples, never provider account IDs.
        doc=uuid4()
        with self.pg.connect() as conn:
            company=value(conn,"select coalesce(max(company_id),0)+1 from billing.sandbox_companies")
            seller="315143296_"+str(company)
            buyer="315143296_"+str(company+100)
            conn.execute("insert into billing.sandbox_companies values(%s,%s)",(self.entity,company))
            conn.execute("""update billing.entities set french_services=true,reform_group='large_eti',
                       tax_basis='cash',routing_address=%s,vat_number='FR15000000001',
                       legal_name='Burger Queen',print_identity='{"status":"other"}' where id=%s""",(seller,self.entity))
            conn.execute("""update billing.customers set fiscal_verified=true,siren='000000002',
                       routing_address=%s,vat_number='FR15000000002',legal_name='Tricatel'
                       where entity_id=%s""",(buyer,self.entity))
        review="select billing_api.review_invoice(%s,%s,'invoice',null,%s)"
        args=(self.entity,self.client,Jsonb(self.content))
        with self.as_user() as conn:
            self.assertIn("buyer_endpoint",value(conn,review,args))
            self.save(conn,doc)
        with self.assertRaisesRegex(psycopg.Error,"MISSING_MENTIONS"),self.as_user() as conn:
            self.issue(conn,doc)
        with self.pg.connect() as conn:
            legal=value(conn,"select siren from billing.entities where id=%s",(self.entity,))
            conn.execute("""insert into billing.sandbox_routes(entity_id,customer_id,company_id,buyer_company_id,seller_siren,buyer_siren)
                            values(%s,%s,%s,%s,%s,'000000002')""",(self.entity,self.client,company,company+100,legal))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user() as conn:
            conn.execute("delete from billing.sandbox_routes")
        with self.as_user(self.other) as conn:
            self.assertEqual(value(conn,"select count(*) from billing.sandbox_routes where entity_id=%s",(self.entity,)),0)
        with self.as_user() as conn:
            self.assertEqual(value(conn,review,args),[])
        for other in (buyer+"_replyto",seller,buyer+"9","000000002"):
            with self.pg.connect() as conn:
                conn.execute("update billing.customers set routing_address=%s where entity_id=%s",(other,self.entity))
            with self.as_user() as conn:
                self.assertIn("buyer_endpoint",value(conn,review,args))
        with self.pg.connect() as conn:
            conn.execute("update billing.customers set routing_address=%s where entity_id=%s",(buyer,self.entity))
            conn.execute("update billing.entities set routing_address=%s where id=%s",(buyer,self.entity))
        with self.assertRaisesRegex(psycopg.Error,"MISSING_MENTIONS"),self.as_user() as conn:
            self.issue(conn,doc)
        with self.pg.connect() as conn:
            conn.execute("update billing.entities set routing_address=%s where id=%s",(seller,self.entity))
        with self.as_user() as conn:
            self.issue(conn,doc)
            receipt=value(conn,"select billing_api.prepare_delivery(%s,%s,%s)",(self.entity,doc,uuid4()))
            self.assertEqual(receipt["plan"]["channel"],"platform")
            xml=receipt["xml"]
            root=ET.fromstring(xml)
            for role,address,number in (("Supplier",seller,legal),("Customer",buyer,"000000002")):
                party=root.find("{*}Accounting"+role+"Party/{*}Party")
                endpoint=party.find("{*}EndpointID")
                self.assertEqual((endpoint.get("schemeID"),endpoint.text),("0225",address))
                self.assertEqual(party.findtext("{*}PartyLegalEntity/{*}CompanyID"),number)
            self.assertEqual(hashlib.sha256(xml.encode()).hexdigest(),receipt["sha256"])
        if os.environ.get("BILLING_TEST_UBL_VALIDATORS"):
            from validate_xml import validate
            validate([("Routage sandbox distinct du numéro fictif",xml)])

    def test_payment_pilot_ubl_and_wrong_balance(self):
        import os
        import subprocess
        from cluster import ROOT
        script="""import {pilotDocuments} from './services/billing/providers/superpdp-pilot.mjs';
                  console.log(JSON.stringify(pilotDocuments(7,8)));"""
        docs=json.loads(subprocess.check_output(["node","--input-type=module","-e",script],cwd=ROOT,timeout=10))
        good,bad=docs["invoice"],docs["negative"]
        self.assertEqual(good["xml"].replace(good["number"],bad["number"]).replace(
            '>300.00</cbc:PayableAmount>', '>300.01</cbc:PayableAmount>'),bad["xml"])
        if os.environ.get("BILLING_TEST_UBL_VALIDATORS"):
            from validate_xml import validate
            validate([("pilot",good["xml"])])
            with self.assertRaises(AssertionError) as err:
                validate([("negative",bad["xml"])])
            name,stylesheet,errors=err.exception.args[0]
            self.assertEqual((name,stylesheet),("negative","EN16931.xslt"))
            self.assertIn("BR-CO-16",[identifier for identifier,_ in errors])

    def test_sandbox_dispatch_across_restarts(self):
        import subprocess
        from cluster import ROOT
        from services.billing.fixture_vault import verify_export
        from services.billing.report_worker import drain
        with self.pg.connect() as conn:
            conn.execute("""update billing.entities set french_services=true,reform_group='large_eti',
                        tax_basis='cash',routing_address=siren where id=%s""",(self.entity,))
            conn.execute("""update billing.customers set fiscal_verified=true,siren='000000002',
                        routing_address='000000002' where entity_id=%s""",(self.entity,))
            company=value(conn,"select coalesce(max(company_id),0)+1 from billing.sandbox_companies")
            conn.execute("insert into billing.sandbox_companies values(%s,%s)",(self.entity,company))
        original=uuid4()
        for mode,doc in (("normal",original),("lost",uuid4()),("refused",uuid4())):
            with self.as_user() as conn:
                if mode=="lost":
                    self.save(conn,doc,kind="credit",original=original)
                else:
                    self.save(conn,doc)
                self.issue(conn,doc)
                receipt=value(conn,"select billing_api.prepare_delivery(%s,%s,%s)",(self.entity,doc,uuid4()))
                self.assertEqual(receipt["plan"]["channel"],"platform")
            payload={"entity":str(self.entity),"document":str(doc),"companyId":company,"mode":mode}
            subprocess.run(["node","tests/billing/sandbox_trial.mjs"],cwd=ROOT,input=json.dumps(payload).encode(),
                           env=self.pg.env,check=True,timeout=30)
            with self.as_user() as conn:
                info=value(conn,"select billing_api.delivery(%s,%s)",(self.entity,doc))
                self.assertEqual(info["sandbox"],"rejected" if mode=="refused" else "submitted")
                self.assertIs(info["history_complete"],None if mode=="refused" else True)
                self.assertNotIn("run_id",info)
                codes={"normal":["api:uploaded","fr:200","fr:201","fr:202","fr:203"],
                       "lost":["api:validated","fr:213"],"refused":[]}
                self.assertEqual([event["code"] for event in info["events"]],codes[mode])
                self.assertNotIn("external_id",info)
                self.assertNotIn("company_id",info)
                if mode=="normal":
                    pay=self.action(conn,doc,"payment",{"amount":"2.45","method":"transfer","date":str(date.today())})
            if mode=="normal":
                self.assertEqual(drain(self.pg.connect,self.entity),["prepared"])
                with self.as_user() as conn:
                    self.action(conn,doc,"reverse",{"payment_id":str(pay),"reason":"Correction de recette"})
                self.assertEqual(drain(self.pg.connect,self.entity),["review"])
        with self.as_user() as conn:
            bundle=value(conn,"select billing.export_entity(%s)",(self.entity,))
            self.assertEqual(len(bundle["sandbox_attempts"]),3)
            self.assertEqual(len(bundle["sandbox_links"]),3)
            self.assertEqual(len(bundle["transmission_events"]),7)
            self.assertEqual(len(verify_export(bundle,self.entity)),6)
            self.assertEqual(bundle["event_index_version"],1)
            self.assertEqual(bundle["recovery_index_version"],2)
            moved=deepcopy(bundle)
            left,right=moved["dispatches"][:2]
            self.assertNotEqual(left["sha256"],right["sha256"])
            for key in ("sha256","xml_base64"):
                left[key],right[key]=right[key],left[key]
            with self.assertRaisesRegex(ValueError,"Inventaire"):
                verify_export(moved,self.entity)
            self.assertEqual(sorted(len(t["event_codes"]) for t in bundle["dispatches"]),[0,2,5])
            self.assertNotIn("sandbox_syncs",bundle)
            for change in ("move","remove","duplicate","replace"):
                with self.subTest(change=change):
                    bad=deepcopy(bundle)
                    logs=bad["transmission_events"]
                    rejection=next(e for e in logs if e["code"]=="fr:213")
                    if change=="move": rejection["document_id"]=str(original)
                    if change=="remove": logs.remove(rejection)
                    if change=="duplicate": logs.append(deepcopy(rejection))
                    if change=="replace": rejection["code"]="fr:203"
                    with self.assertRaises(ValueError):
                        verify_export(bad,self.entity)
            bad=deepcopy(bundle)
            bad["sandbox_links"][0]["company_id"]+=1
            with self.assertRaises(ValueError):
                verify_export(bad,self.entity)
        with self.as_user(self.other) as conn:
            self.assertEqual(value(conn,"select count(*) from billing.sandbox_links where entity_id=%s",(self.entity,)),0)
            self.assertIsNone(value(conn,"select billing_api.delivery(%s,%s)",(self.entity,original)))
        for sql in ("select external_id from billing.sandbox_attempts","select company_id from billing.sandbox_links",
                    "select run_id from billing.sandbox_syncs","select checked_through from billing.sandbox_syncs",
                    "select billing.begin_sandbox_sync(null,null,null,null,null)",
                    "select billing.finish_sandbox_sync(null,null,null,null)",
                    "select billing.sandbox_dispatch_context(null,null)",
                    "select billing.save_sandbox_receipt(null,null,null,null,null,null,null)"):
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user() as conn:
                conn.execute(sql)

    def test_sandbox_events_are_atomic_and_never_settle_a_balance(self):
        doc,reference = uuid4(),uuid4()
        with self.pg.connect() as conn:
            conn.execute("""update billing.entities set french_services=true,reform_group='large_eti',
                     tax_basis='cash',routing_address=siren where id=%s""",(self.entity,))
            conn.execute("""update billing.customers set fiscal_verified=true,siren='000000002',
                     routing_address='000000002' where entity_id=%s""",(self.entity,))
            company = value(conn,"select coalesce(max(company_id),0)+1 from billing.sandbox_companies")
            conn.execute("insert into billing.sandbox_companies values(%s,%s)",(self.entity,company))
        with self.as_user() as conn:
            self.save(conn,doc)
            self.issue(conn,doc)
            receipt=value(conn,"select billing_api.prepare_delivery(%s,%s,%s)",(self.entity,doc,uuid4()))
            self.assertEqual(receipt["plan"]["channel"],"platform")
        event={"providerEventId":37,"code":"api:uploaded","occurredAt":"2026-12-10T10:00:00Z"}
        page={"companyId":company,"externalId":str(reference),"providerDocumentId":81,"afterId":0,"events":[event]}
        sql="select billing.save_sandbox_page(%s,%s,%s)"
        with self.pg.connect() as conn:
            self.assertTrue(value(conn,"select billing.claim_sandbox_attempt(%s,%s,%s,%s,%s)",
                            (self.entity,doc,company,receipt["sha256"],reference)))
            def persist(payload):
                return value(conn,sql,(self.entity,doc,Jsonb(payload)))
            self.assertEqual(persist(page),37)
            self.assertEqual(persist(page),37)
            second=dict(event,providerEventId=42,code="api:rejected")
            for bad in (dict(page,companyId=company+1),dict(page,externalId=str(uuid4())),
                        dict(page,providerDocumentId=82),dict(page,afterId=40,events=[second]),
                        dict(page,events=[dict(event,code="api:sent")]),
                        dict(page,afterId=37,events=[second,second])):
                with self.assertRaisesRegex(psycopg.Error,"BILLING_SANDBOX_"),conn.transaction():
                    persist(bad)
            self.assertEqual(value(conn,"select count(*) from billing.transmission_events where entity_id=%s",(self.entity,)),1)
            self.assertEqual(persist(dict(page,afterId=37,events=[second])),42)
        with self.as_user() as conn:
            state=value(conn,"select billing_api.delivery(%s,%s)",(self.entity,doc))
            from services.billing.fixture_vault import verify_export
            archive=value(conn,"select billing.export_entity(%s)",(self.entity,))
            self.assertEqual(archive["sandbox_links"][0]["provider_document_id"],81)
            self.assertEqual(len(archive["transmission_events"]),2)
            verify_export(archive,self.entity)
            self.assertEqual([x["code"] for x in state["events"]],["api:uploaded","api:rejected"])
            self.assertEqual(value(conn,"select paid from billing_api.balances where entity_id=%s and id=%s",(self.entity,doc)),0)
        with self.as_user(self.other) as conn:
            self.assertIsNone(value(conn,"select billing_api.delivery(%s,%s)",(self.entity,doc)))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user() as conn:
            value(conn,sql,(self.entity,doc,Jsonb(page)))

    def test_external_handoff_is_single_and_never_a_provider_return(self):
        manual="select billing_api.fixture_handoff(%s,%s,%s,%s,%s)"
        auto="select billing_api.prepare_delivery(%s,%s,%s)"
        doc,second=uuid4(),uuid4()
        races=[uuid4() for _ in range(4)]
        with self.pg.connect() as conn:
            conn.execute("update billing.entities set french_services=true,reform_group='large_eti',tax_basis='cash',routing_address=siren where id=%s",(self.entity,))
            conn.execute("update billing.customers set fiscal_verified=true,siren='000000002',routing_address='000000002' where entity_id=%s",(self.entity,))
        args=(self.entity,doc)
        with self.as_user() as conn:
            for d in (doc,second,*races):
                self.save(conn,d)
                self.issue(conn,d)
            initial=value(conn,manual,(*args,"status",None,None))
            self.assertFalse(initial["linked"])
            self.assertEqual(initial["phase"],"available")
        for user in (self.reader,self.other):
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(user) as conn:
                value(conn,manual,(*args,"reserve",None,None))
        with self.as_user() as conn:
            status=value(conn,manual,(*args,"reserve",None,None))
            self.assertEqual(status["phase"],"reserved")
            self.assertIn("<Invoice ",status["xml"])
            self.assertEqual(status,value(conn,manual,(*args,"reserve",None,None)))
            from services.billing.fixture_vault import verify_export
            export="select billing_api.export_entity(%s)"
            reserved=value(conn,export,(self.entity,))
            verify_export(reserved,self.entity)
            row,=reserved["manual_handoffs"]
            self.assertEqual((row["phase"],row["day"],row["reference"]),("reserved",None,None))
            self.assertEqual(base64.b64decode(row["xml_base64"]).decode(),status["xml"])
            bad=deepcopy(reserved)
            bad["manual_handoffs"][0]["reference"]="RECU"
            with self.assertRaises(ValueError):
                verify_export(bad,self.entity)
            self.assertEqual(value(conn,"select count(*) from billing.dispatches where document_id=%s",(doc,)),0)
        with self.assertRaisesRegex(psycopg.Error,"BILLING_CHANNEL_TAKEN"),self.as_user() as conn:
            value(conn,auto,(*args,uuid4()))
        for day,ref in [(status["issued"],"   "),(date.today()+timedelta(days=5),"TEST"),("2000-01-01","TEST")]:
            with self.assertRaisesRegex(psycopg.Error,"BILLING_HANDOFF_DETAILS"),self.as_user() as conn:
                value(conn,manual,(*args,"confirm",day,ref))
        with self.as_user() as conn:
            receipt=value(conn,manual,(*args,"confirm",status["issued"],"TEST-25"))
            self.assertEqual(receipt["phase"],"declared")
            self.assertIsNone(receipt["xml"])
            self.assertEqual(receipt,value(conn,manual,(*args,"confirm",status["issued"],"TEST-25")))
            self.assertEqual(receipt,value(conn,manual,(*args,"status",None,None)))
            self.assertEqual(value(conn,"select count(*) from billing.dispatches where document_id=%s",(doc,)),0)
            value(conn,auto,(self.entity,second,uuid4()))
            bundle=value(conn,export,(self.entity,))
            verify_export(bundle,self.entity)
            declared,=bundle["manual_handoffs"]
            self.assertEqual((declared["document_id"],declared["phase"],declared["day"],declared["reference"]),
                             (str(doc),"declared",status["issued"],"TEST-25"))
            self.assertEqual(declared["xml_base64"],row["xml_base64"])
            for field,corrupt in (("entity_id",str(self.other_entity)),("day","2026-02-31"),
                    ("document_id",str(second)),("phase","reserved"),("reference","TEST-26"),("xml_base64","ZmF1eA==")):
                bad=deepcopy(bundle)
                bad["manual_handoffs"][0][field]=corrupt
                with self.assertRaises(ValueError):
                    verify_export(bad,self.entity)
            missing=deepcopy(bundle)
            del missing["manual_handoffs"]
            with self.assertRaises(ValueError):
                verify_export(missing,self.entity)
        with self.as_user(self.other) as conn:
            self.assertEqual(value(conn,export,(self.other_entity,))["manual_handoffs"],[])
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(aal="aal1") as conn:
            value(conn,export,(self.entity,))
        with self.assertRaisesRegex(psycopg.Error,"BILLING_CHANNEL_TAKEN"),self.as_user() as conn:
            value(conn,manual,(*args,"confirm",status["issued"],"OTHER"))
        with self.assertRaisesRegex(psycopg.Error,"BILLING_CHANNEL_TAKEN"),self.as_user() as conn:
            value(conn,manual,(self.entity,second,"reserve",None,None))
        gate=Barrier(2)
        def try_route(is_manual):
            try:
                with self.as_user() as conn:
                    gate.wait(timeout=10)
                    if is_manual:
                        value(conn,manual,(self.entity,race,"reserve",None,None))
                    else:
                        value(conn,auto,(self.entity,race,uuid4()))
                return True
            except psycopg.Error as error:
                if "BILLING_CHANNEL_TAKEN" not in str(error):
                    raise
                return False
        with ThreadPoolExecutor(max_workers=2) as pool:
            for race in races:
                self.assertEqual(sum(pool.map(try_route,[True,False])),1)

    def test_archived_ubl_and_dispatch_authorization(self):
        import os
        from xml.etree import ElementTree as ET
        with self.pg.connect() as conn:
            conn.execute("update billing.entities set french_services=true,reform_group='large_eti',tax_basis='cash',routing_address=siren,recovery_notice='Indemnité de test',penalty_notice='Pénalité de test',discount_notice='Sans escompte',vat_number='FR00000000001' where id=%s",(self.entity,))
            conn.execute("update billing.customers set fiscal_verified=true,siren='000000002',routing_address='000000002' where entity_id=%s",(self.entity,))
        documents=[]
        base=deepcopy(self.content)
        base.update(service_start=str(date.today()-timedelta(days=2)),service_framework="other",
                    framework_label="Atelier en partenariat",framework_profile="ordinary")
        base["lines"][0]["label"]='Atelier <A> & "B"'
        base["lines"][0].update(service_dates=[base["service_date"],base["service_start"]],final_client="Ateliers & Cie",city="Chelles",postal_prefix="77")
        base["lines"].append(dict(base["lines"][0],vat_rate="5.5",service_dates=[base["service_date"]],final_client="Autre site",city="Paris",postal_prefix="75"))
        with self.as_user() as conn:
            conn.execute("select set_config('app.settings.billing_bank_active','1',true),set_config('app.settings.billing_bank_v1',repeat('2',64),true)")
            value(conn,"select billing_api.set_fixture_bank(%s,%s,0,'FR4900000000000000000000001')",(self.entity,uuid4()))
            doc=uuid4()
            self.save(conn,doc,content=base)
            self.issue(conn,doc)
            def dispatch(document):
                return value(conn,"select billing_api.prepare_delivery(%s,%s,%s)",(self.entity,document,uuid4()))
            receipt=dispatch(doc)
            self.assertEqual(dispatch(doc),receipt)
            documents.append(("facture mixte sur plusieurs jours",receipt["xml"]))
            root=ET.fromstring(receipt["xml"])
            self.assertEqual(root.findtext("{*}InvoicePeriod/{*}StartDate"),base["service_start"])
            self.assertEqual(root.findtext("{*}InvoicePeriod/{*}EndDate"),base["service_date"])
            lines=root.findall("{*}InvoiceLine")
            self.assertEqual(lines[0].findtext("{*}InvoicePeriod/{*}StartDate"),base["service_start"])
            self.assertEqual(lines[1].findtext("{*}InvoicePeriod/{*}StartDate"),base["service_date"])
            self.assertIn("Ateliers & Cie · Chelles (77)",lines[0].findtext("{*}Item/{*}Description"))
            self.assertIn("Paris (75)",lines[1].findtext("{*}Item/{*}Description"))
            self.assertEqual(root.findtext("{*}ProfileID"),"S1")
            self.assertEqual(root.findtext("{*}PaymentMeans/{*}PayeeFinancialAccount/{*}ID"),"FR4900000000000000000000001")
            self.assertIn("Atelier &lt;A&gt; &amp;",receipt["xml"])
            self.assertEqual(hashlib.sha256(receipt["xml"].encode()).hexdigest(),receipt["sha256"])
            self.assertEqual(ET.fromstring(receipt["xml"]).tag.split('}')[-1],"Invoice")
            credit=uuid4()
            value(conn,"select billing_api.save_draft(%s,%s,%s,0,%s,'credit',%s,%s)",
                  (self.entity,credit,uuid4(),self.client,doc,Jsonb(base)))
            self.issue(conn,credit)
            documents.append(("avoir",dispatch(credit)["xml"]))
            correction=uuid4()
            value(conn,"select billing_api.save_draft(%s,%s,%s,0,%s,'correction',%s,%s)",
                  (self.entity,correction,uuid4(),self.client,doc,Jsonb(base)))
            self.issue(conn,correction)
            documents.append(("rectification",dispatch(correction)["xml"]))
            deposit=uuid4()
            value(conn,"select billing_api.save_draft(%s,%s,%s,0,%s,'deposit',null,%s)",
                  (self.entity,deposit,uuid4(),self.client,Jsonb(base)))
            self.issue(conn,deposit)
            deposit_xml=dispatch(deposit)["xml"]
            documents.append(("acompte",deposit_xml))
            gross=value(conn,"select gross from billing_api.balances where entity_id=%s and id=%s",(self.entity,deposit))
            value(conn,"select billing_api.record_action(%s,%s,%s,'payment',%s)",(self.entity,deposit,uuid4(),Jsonb(
                {"amount":str(gross),"method":"transfer","date":str(date.today())})))
            final=uuid4()
            content=deepcopy(base)
            for line in content["lines"]:
                line["quantity"]="3"
            content["deposits"]=[str(deposit)]
            self.save(conn,final,content=content)
            self.issue(conn,final)
            documents.append(("déduction acompte",dispatch(final)["xml"]))
            franchise=uuid4()
            exempt=deepcopy(base)
            for line in exempt["lines"]:
                line.update(regime="franchise",vat_rate="0")
            self.save(conn,franchise,content=exempt)
            self.issue(conn,franchise)
            documents.append(("franchise",dispatch(franchise)["xml"]))
            for natures, profile in [(("goods","goods"),"B1"),(("goods","service"),"M1")]:
                content=deepcopy(base)
                content["ship_to"]={"street":"4 rue de la Recette","postal":"77500","city":"Chelles","country":"FR"}
                for line,nature in zip(content["lines"],natures):
                    line.update(nature=nature,unit="pièce" if nature=="goods" else "heure")
                document=uuid4()
                self.save(conn,document,content=content)
                self.issue(conn,document)
                xml=dispatch(document)["xml"]
                documents.append((profile,xml))
                root=ET.fromstring(xml)
                self.assertEqual(root.findtext("{*}Delivery/{*}DeliveryLocation/{*}Address/{*}PostalZone"),"77500")
                self.assertEqual(root.findtext("{*}ProfileID"),profile)
                self.assertEqual([x.text for x in root.findall(".//{*}ItemClassificationCode")],["G"] if profile=="M1" else [])
            bundle=value(conn,"select billing_api.export_entity(%s)",(self.entity,))
            self.assertEqual(len(bundle["dispatches"]),8)
        with self.pg.connect() as conn:
            company=value(conn,"select coalesce(max(company_id),0)+1 from billing.sandbox_companies")
            conn.execute("insert into billing.sandbox_companies values(%s,%s)",(self.entity,company))
            def claim(ref):
                return value(conn,"select billing.claim_sandbox_attempt(%s,%s,%s,%s,%s)",
                             (self.entity,doc,company,receipt["sha256"],ref))
            external = uuid4()
            self.assertTrue(claim(external))
            self.assertFalse(claim(external))
            with self.assertRaisesRegex(psycopg.Error,"BILLING_SANDBOX_ATTEMPT_MISMATCH"), conn.transaction():
                claim(uuid4())
            self.assertFalse(claim(external))
        with self.as_user(self.other) as conn:
            self.assertIsNone(value(conn,"select billing_api.delivery(%s,%s)",(self.entity,doc)))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(self.reader) as conn:
            value(conn,"select billing_api.prepare_delivery(%s,%s,%s)",(self.entity,doc,uuid4()))
        if os.environ.get("BILLING_TEST_UBL_VALIDATORS"):
            from validate_xml import validate
            validate(documents)
            # Only change in-memory copies of two already validated fixture XMLs.
            for label,original in documents[:2]:
                self.check_invalid_ubl_amounts(label,original)

    def check_invalid_ubl_amounts(self,label,original):
        from decimal import Decimal
        from lxml import etree
        from validate_xml import validate
        # A schema error is not proof of a semantic rule and conversely.
        due="{*}LegalMonetaryTotal/{*}PayableAmount"
        tax="{*}TaxTotal/{*}TaxAmount"
        for path,offset,rule in [(due,"0.01","BR-CO-16"),(tax,"5.00","BR-CO-14")]:
            with self.subTest(document=label,rule=rule):
                copy=etree.fromstring(original.encode())
                field=copy.find(path)
                self.assertIsNotNone(field)
                field.text=format(Decimal(field.text)+Decimal(offset),".2f")
                with self.assertRaises(AssertionError) as err:
                    validate([(label,etree.tostring(copy,encoding="unicode"))])
                name,stylesheet,errors=err.exception.args[0]
                self.assertEqual((name,stylesheet),(label,"EN16931.xslt"))
                self.assertIn(rule,[identifier for identifier,_ in errors])
        with self.subTest(document=label,rule="UBL-PayableAmount"):
            copy=etree.fromstring(original.encode())
            field=copy.find(due)
            self.assertIsNotNone(field)
            field.getparent().remove(field)
            with self.assertRaisesRegex(etree.DocumentInvalid,"PayableAmount"):
                validate([(label,etree.tostring(copy,encoding="unicode"))])

    def test_line_dates_and_location(self):
        day=str(date.today())
        with self.as_user() as conn:
            for patch in ({"service_dates":[]},{"service_dates":["2026-02-31"]},{"service_dates":[day],"period_start":"2099-12-31"},{"service_dates":[day],"postal_prefix":"77500"}):
                content=deepcopy(self.content)
                content["lines"][0].update(patch)
                with self.assertRaisesRegex(psycopg.Error,"BILLING_LINE_"),conn.transaction():
                    value(conn,"select billing_api.preview_document(%s,%s,'invoice',null,%s)",(self.entity,self.client,Jsonb(content)))
            content=deepcopy(self.content)
            content["service_date"]="2000-01-01"
            content["lines"][0].update(service_dates=[day,day],final_client="Client final",city="Chelles",postal_prefix="77")
            doc=uuid4()
            self.save(conn,doc,content=content)
            self.issue(conn,doc)
            frozen=value(conn,"select snapshot from billing.documents where id=%s",(doc,))
            self.assertEqual(frozen["service_date"],day)
            self.assertEqual(frozen["amounts"]["lines"][0]["service_dates"],[day])

    def test_tax_regimes_and_chronology(self):
        with self.pg.connect() as conn:
            conn.execute("update billing.entities set training_certificate=true where id=%s", (self.entity,))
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

    def test_contact_recipients_and_frozen_iban(self):
        doc, later = uuid4(), uuid4()
        iban="FR4900000000000000000000001"
        with self.pg.connect() as conn:
            conn.execute("update billing.entities set french_services=true,reform_group='sme_micro' where id=%s",(self.entity,))
            conn.execute("update billing.customers set category='individual',fiscal_verified=true,email_consent=true,billing_email='main@example.invalid',siren='000000002',contacts=%s where entity_id=%s",(Jsonb([
                {"first":"Alix","email":"alix@example.invalid","invoice_mail":True},
                {"phone":"0100000000","email":"unlisted@example.invalid"}]),self.entity))
        with self.as_user() as conn:
            conn.execute("select set_config('app.settings.billing_bank_active','1',true),set_config('app.settings.billing_bank_v1',repeat('1',64),true)")
            value(conn,"select billing_api.set_fixture_bank(%s,%s,0,%s)",(self.entity,uuid4(),iban))
            self.save(conn,doc)
            self.issue(conn,doc)
            value(conn,"select billing_api.set_fixture_bank(%s,%s,1,'FR2200000000000000000000002')",(self.entity,uuid4(),))
            self.save(conn,later)
            self.issue(conn,later)
            def snapshot(d):
                return value(conn,"select snapshot from billing.documents where id=%s",(d,))
            self.assertEqual(snapshot(doc)["amounts"]["transfer_iban"],iban)
            self.assertEqual(snapshot(later)["amounts"]["transfer_iban"],"FR2200000000000000000000002")
            def dispatch(to,cc):
                return value(conn,"select billing_api.prepare_recipients(%s,%s,%s,%s,%s)",(self.entity,doc,uuid4(),to,Jsonb(cc)))
            for addr,cc in [("unlisted@example.invalid",[]),("main@example.invalid",["main@example.invalid"]),("outside@example.invalid",[])]:
                with self.assertRaisesRegex(psycopg.Error,"RECIPIENTS"),conn.transaction():
                    dispatch(addr,cc)
            result=dispatch("alix@example.invalid",["main@example.invalid"])
            self.assertEqual(result["plan"]["mail_to"],"alix@example.invalid")
            self.assertEqual(result["plan"]["mail_cc"],["main@example.invalid"])
            self.assertEqual(dispatch("alix@example.invalid",["main@example.invalid"]),result)
            with self.assertRaisesRegex(psycopg.Error,"COMMAND_CONFLICT"),conn.transaction():
                dispatch("main@example.invalid",[])

    def test_bank_select_has_one_policy_and_writes_stay_scoped(self):
        with self.pg.connect() as conn:
            rules = conn.execute("""select cmd from pg_policies
                where schemaname='billing' and tablename='bank_accounts'
                  and 'billing_writer'=any(roles) order by cmd""").fetchall()
            self.assertEqual(rules, [('INSERT',), ('SELECT',), ('UPDATE',)])
            self.assertFalse(value(conn, "select has_table_privilege('billing_writer','billing.bank_accounts','DELETE')"))
        with self.as_user(self.reader) as conn:
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), conn.transaction():
                value(conn,"select billing_api.set_fixture_bank(%s,%s,0,'FR4900000000000000000000001')",
                      (self.entity,uuid4()))

    def test_bank_key_rotation_and_scope(self):
        import secrets
        keys=[secrets.token_hex(32) for _ in range(2)]
        digits="0"*20+"321"
        iban="FR"+str(98-int(digits+"152700")%97).zfill(2)+digits
        def configure(conn,active):
            for i,k in enumerate(keys,1):
                conn.execute("select set_config(%s,%s,true)",("app.settings.billing_bank_v"+str(i),k))
            conn.execute("select set_config('app.settings.billing_bank_active',%s,true)",(str(active),))
        for rev in (0,1):
            with self.as_user() as conn:
                configure(conn,rev+1)
                value(conn,"select billing_api.set_fixture_bank(%s,%s,%s,%s)",(self.entity,uuid4(),rev,iban))
            with self.pg.connect() as conn:
                ciphertext,version=conn.execute("select ciphertext,key_version from billing.bank_accounts where entity_id=%s",(self.entity,)).fetchone()
                self.assertNotIn(iban.encode(),bytes(ciphertext))
                self.assertEqual(version,rev+1)
        with self.as_user() as conn:
            conn.execute("select set_config('app.settings.billing_bank_v2',%s,true)",(keys[1],))
            bundle=value(conn,"select billing_api.export_entity(%s)",(self.entity,))
            self.assertEqual(bundle["beneficiary_iban"],iban)
            self.assertEqual(len(bundle["bank_history"]),2)
        with self.as_user(self.other) as conn:
            self.assertEqual(value(conn,"select count(*) from billing_api.bank_summary where entity_id=%s",(self.entity,)),0)
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(self.reader) as conn:
            value(conn,"select billing_api.set_fixture_bank(%s,%s,2,%s)",(self.entity,uuid4(),iban))

    def test_portable_after_account_closure_and_representative_change(self):
        import os
        from services.billing.fixture_vault import FixtureVault,verify_export
        doc,proof,representative=uuid4(),uuid4(),uuid4()
        raw=base64.b64encode(b"%PDF-1.7 preuve de recette").decode()
        request="select billing_api.export_entity(%s)"
        ids=(self.entity,)
        with self.as_user() as conn:
            self.save(conn,doc)
            self.issue(conn,doc)
            first=self.action(conn,doc,"payment",{"amount":"14.10","method":"transfer","date":str(date.today())})
            self.action(conn,doc,"payment",{"amount":"5.25","method":"card","date":str(date.today())})
            self.action(conn,doc,"reverse",{"payment_id":str(first),"reason":"Correction de recette"})
            self.action(conn,doc,"open_case",{"type":"dispute"})
            store_fixture_pdf(conn, self.entity, doc, proof, raw)
            before=value(conn,request,ids)
        key=os.urandom(32)
        path=self.pg.base/"closure.sqlite"
        vault=FixtureVault(path,key)
        self.addCleanup(vault.close)
        receipt=vault.archive_export(self.entity,"cloture",date.today(),before)
        self.assertEqual(len(before["recovery_index"]["payments"]),3)
        for fault in ("evidence","payment","reversal","number","series","index","collection"):
            with self.subTest(fault=fault):
                bad=deepcopy(before)
                if fault=="payment": bad["actions"][0]["data"]["amount"]=12
                if fault=="reversal":
                    next(a for a in bad["actions"] if a["kind"]=="reverse")["data"]["payment_id"]=str(uuid4())
                if fault=="evidence": bad["evidence"].clear()
                if fault=="number": bad["documents"][0]["number"]="Autre numéro"
                if fault=="series": bad["series"]["entity_id"]=str(self.other_entity)
                if fault=="index": del bad["recovery_index"]
                if fault=="collection": del bad["bank_history"]
                with self.assertRaises(ValueError):
                    vault.archive_export(self.entity,fault,date.today(),bad)
                with self.assertRaises(KeyError):
                    vault.restore(str(self.entity),fault)
        # A second business legitimately reuses the same local document ID.
        with self.as_user(self.other) as conn:
            self.save(conn,doc,client=self.other_client,entity=self.other_entity)
            value(conn,"select billing.issue_simulation(%s,%s,%s,1)",(self.other_entity,doc,uuid4()))
            unrelated=value(conn,request,(self.other_entity,))
            self.assertEqual(unrelated["documents"][0]["number"],before["documents"][0]["number"])
            self.assertEqual(unrelated["evidence"],[])
            self.assertEqual(unrelated["actions"],[])
        vault.archive_export(self.other_entity,"cloture",date.today(),unrelated)
        with self.pg.connect() as conn:
            conn.execute("delete from auth.users where id=%s",(self.owner,))
            conn.execute("insert into auth.users values (%s)",(representative,))
            conn.execute("insert into public.trainers values (%s,%s)",(uuid4(),representative))
        for who in (self.owner,self.other,self.of,self.admin,representative):
            with self.as_user(who) as conn:
                self.assertIsNone(value(conn,"select billing_api.fetch_evidence(%s,%s)",(self.entity,proof)))
                self.assertIsNone(value(conn,"select billing_api.document(%s,%s)",(self.entity,doc)))
        for who in (self.owner,self.other,self.reader,self.editor,self.of,self.admin,representative):
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(who) as conn:
                value(conn,request,ids)
        reopened=FixtureVault(path,key)
        self.addCleanup(reopened.close)
        self.assertEqual(reopened.restore_export(self.entity,"cloture",receipt),before)
        with self.assertRaisesRegex(ValueError,"Empreinte"):
            reopened.restore_export(self.other_entity,"cloture",receipt)
        # Fixture provisioning only. Closing an account does not grant anyone ownership.
        with self.pg.connect() as conn:
            conn.execute("insert into billing.memberships values (%s,'trainer',%s,'owner')",(self.entity,representative))
            conn.execute("insert into billing.pilot_seats values (1,%s,true)",(representative,))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(representative,aal="aal1") as conn:
            value(conn,request,ids)
        with self.as_user(representative) as conn:
            recovered=value(conn,request,ids)
            self.assertEqual(verify_export(recovered,self.entity),verify_export(before,self.entity))
            for name in ("documents","series","actions","events","evidence","archives"):
                self.assertEqual(recovered[name],before[name],name)
            self.assertEqual(value(conn,"select billing_api.fetch_evidence(%s,%s)",(self.entity,proof)),raw)
            self.assertEqual(conn.execute("select paid,remaining,suspended from billing_api.balances where entity_id=%s and id=%s",
                             (self.entity,doc)).fetchone(),(Decimal("5.25"),Decimal("28.85"),True))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege),self.as_user(representative) as conn:
            value(conn,request,(self.other_entity,))

    def test_portable_export_over_one_page(self):
        from services.billing.fixture_vault import verify_export
        with self.as_user() as conn:
            for n in range(120):
                doc=uuid4()
                self.save(conn,doc)
                self.issue(conn,doc)
            bundle=value(conn,"select billing_api.export_entity(%s)",(self.entity,))
            self.assertEqual(len(bundle["documents"]),120)
            self.assertEqual(len(verify_export(bundle,self.entity)),120)
            self.assertEqual(len(bundle["events"]),240)
            self.assertEqual(bundle["series"]["last_value"],10119)

    def test_disaster_restore_to_independent_cluster_and_vendor_exit(self):
        import json
        import os
        from services.billing.fixture_vault import FixtureVault,canonical,verify_export
        doc=uuid4()
        with self.as_user() as conn:
            self.save(conn,doc)
            self.issue(conn,doc)
            bundle=value(conn,"select billing_api.export_entity(%s)",(self.entity,))
        from services.billing.report_worker import process_day
        self.assertEqual(process_day(self.pg.connect,self.entity),"review")
        with self.as_user() as conn:
            bundle=value(conn,"select billing_api.export_entity(%s)",(self.entity,))
        self.assertEqual(len(bundle["report_drafts"]),1)
        manifest=verify_export(bundle,self.entity)
        altered=deepcopy(bundle)
        altered["archives"][0]["base64"]=base64.b64encode(b"altered").decode()
        with self.assertRaisesRegex(ValueError,"Empreinte"):
            verify_export(altered,self.entity)
        for change in ("snapshot","entity_id","report","duplicate"):
            altered=deepcopy(bundle)
            if change=="snapshot":
                altered["documents"][0]["snapshot"]["number"]="FICTIF-2"
            elif change=="entity_id":
                altered["documents"][0]["entity_id"]=str(self.other_entity)
            elif change=="report":
                altered["report_drafts"][0]["draft"]["date"]="2020-01-02"
            else:
                altered["documents"].append(altered["documents"][0])
            with self.assertRaises(ValueError):
                verify_export(altered,self.entity)
        source=self.pg.base/"source.dump"
        self.pg.tool("pg_dump","-Fc","-f",source,"postgres")
        key=os.urandom(32)
        vault=FixtureVault(self.pg.base/"recovery.sqlite",key)
        self.addCleanup(vault.close)
        vault.archive("cluster","snapshot",date.today(),source.read_bytes())
        receipt=vault.archive_export(str(self.entity),"portable",date.today(),bundle)
        self.assertEqual(receipt,hashlib.sha256(canonical(bundle)).hexdigest())
        with self.assertRaisesRegex(ValueError,"Empreinte"):
            vault.restore_export(str(self.entity),"portable","0"*64)
        source.unlink()
        target=Cluster()
        self.addCleanup(target.close)
        target.start()
        self.assertNotEqual(target.port,self.pg.port)
        # Reconstruct the fixture roles separately. The backup has no role passwords.
        with target.connect() as conn:
            conn.execute("create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role billing_writer nologin noinherit nobypassrls; create role billing_report_worker nologin noinherit nobypassrls; create role billing_pdf_worker nologin noinherit nobypassrls; create role billing_evidence_worker nologin noinherit nobypassrls;")
        archive=target.base/"restored.dump"
        archive.write_bytes(vault.restore("cluster","snapshot"))
        target.tool("pg_restore","--exit-on-error","--single-transaction","-d","postgres",archive)
        with target.connect(role="authenticated",user=self.owner) as conn:
            recovered=value(conn,"select billing_api.export_entity(%s)",(self.entity,))
            self.assertEqual(len(recovered["exports"]),len(bundle["exports"])+1)
            self.assertEqual(recovered["recovery_index"]["counts"]["exports"],len(recovered["exports"]))
            expected=deepcopy(bundle["recovery_index"])
            expected["counts"]["exports"]+=1
            self.assertEqual(recovered["recovery_index"],expected)
            for collection in set(bundle)-{"exports","recovery_index"}:
                self.assertEqual(recovered[collection],bundle[collection],collection)
        with target.connect(role="authenticated",user=self.other) as conn:
            self.assertEqual(value(conn,"select count(*) from billing.documents where entity_id=%s",(self.entity,)),0)
        portable=vault.restore_export(str(self.entity),"portable",receipt)
        self.assertEqual(verify_export(portable,self.entity),manifest)
        self.assertEqual(verify_export(recovered,self.entity),manifest)
        with self.assertRaisesRegex(ValueError,"Émetteur"):
            verify_export(portable,self.other_entity)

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
