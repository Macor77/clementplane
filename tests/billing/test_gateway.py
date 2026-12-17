"""Public HTTP contract on real PostgREST; keys, identities, invoices and URLs are local."""
import base64
import hashlib
import hmac
import json
import os
import secrets
import shutil
import socket
import subprocess
import time
import unittest
from urllib.error import HTTPError, URLError
from urllib.request import build_opener, ProxyHandler, Request
from uuid import uuid4

from psycopg import sql

from cluster import Cluster, set_pilot


def b64(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=")


def fixture_session(secret,user,aal="aal2"):
    header = b64(b'{"alg":"HS256","typ":"JWT"}')
    claims = b64(json.dumps({"sub":user,"role":"authenticated","aal":aal,"exp":int(time.time())+120}).encode())
    signed = header+b"."+claims
    signature = b64(hmac.new(secret.encode(),signed,hashlib.sha256).digest())
    return (signed+b"."+signature).decode()


class GatewayTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        binary = os.environ.get("BILLING_TEST_POSTGREST") or shutil.which("postgrest")
        if not binary:
            raise RuntimeError("Installer PostgREST ou fournir BILLING_TEST_POSTGREST")
        cls.pg = Cluster()
        cls.addClassCleanup(cls.pg.close)
        cls.pg.start()
        cls.pg.install()
        cls.secret = secrets.token_urlsafe(48)
        password = secrets.token_urlsafe(32)
        cls.owner,cls.other,cls.entity,cls.customer = [str(uuid4()) for _ in range(4)]
        with cls.pg.connect() as conn:
            conn.execute(sql.SQL("create role billing_test_gateway login noinherit password {}").format(sql.Literal(password)))
            conn.execute("grant anon, authenticated to billing_test_gateway")
            for uid in (cls.owner,cls.other):
                conn.execute("insert into auth.users values (%s)",(uid,))
                conn.execute("insert into trainers values (%s,%s)",(uuid4(),uid))
            conn.execute("insert into billing.entities values (%s,'trainer','000000000','Atelier fictif','Rue test','30 jours')",(cls.entity,))
            conn.execute("""update billing.entities set print_identity='{"status":"ei","civil_name":"Alice Exemple"}',
                vat_number='FR00000000001',recovery_notice='Indemnité de 40 €',discount_notice='Sans escompte',
                penalty_notice='Taux BCE majoré de 10 points',training_certificate=true where id=%s""",(cls.entity,))
            conn.execute("insert into billing.memberships values (%s,'trainer',%s,'owner')",(cls.entity,cls.owner))
            conn.execute("insert into billing.customers values (%s,%s,'Client fictif','Rue test',null,null)",(cls.entity,cls.customer))
            conn.execute("insert into billing.series values (%s,'TEST-',0,null)",(cls.entity,))
            set_pilot(conn,cls.owner)
        cls.start_gateway(binary,password)

    @classmethod
    def start_gateway(cls,binary,password):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port = sock.getsockname()[1]
        env = {k:v for k,v in os.environ.items() if not k.startswith(("PGRST_","PG"))}
        env.update(PGRST_APP_SETTINGS_BILLING_BANK_ACTIVE="1",PGRST_APP_SETTINGS_BILLING_BANK_V1=secrets.token_hex(32),
                   PGRST_DB_URI=f"postgres://billing_test_gateway:{password}@127.0.0.1:{cls.pg.port}/postgres",
                   PGRST_DB_PRE_REQUEST="billing_api.private_response",PGRST_DB_ANON_ROLE="anon", PGRST_DB_SCHEMAS="billing_api", PGRST_JWT_SECRET=cls.secret,
                   PGRST_SERVER_HOST="127.0.0.1", PGRST_SERVER_PORT=str(port), PGRST_DB_CHANNEL_ENABLED="false")
        cls.base = f"http://127.0.0.1:{port}"
        cls.http = build_opener(ProxyHandler({}))
        log = open(cls.pg.base / "gateway.log","w")
        cls.addClassCleanup(log.close)
        proc = subprocess.Popen([binary], env=env, stdout=log, stderr=log)
        def stop():
            proc.terminate()
            proc.wait(timeout=10)
        cls.addClassCleanup(stop)
        for _ in range(150):
            if proc.poll() is not None:
                break
            try:
                status, _ = cls.call("my_entities",cls.owner)
                if status==200:
                    return
            except URLError:
                pass
            time.sleep(0.1)
        raise RuntimeError("PostgREST local indisponible")

    @classmethod
    def call(cls,path,user=None,payload=None,aal="aal2",profile=None,token=None):
        headers = {"Content-Type":"application/json"}
        if user:
            headers["Authorization"] = "Bearer "+fixture_session(cls.secret,user,aal)
        if token:
            headers["Authorization"]="Bearer "+token
        if profile:
            headers["Accept-Profile"] = profile
        req = Request(cls.base+"/"+path, data=None if payload is None else json.dumps(payload).encode(),
                      headers=headers)
        try:
            with cls.http.open(req,timeout=5) as response:
                if response.headers.get("Cache-Control")!="private, no-store":
                    raise AssertionError("Cache privé manquant sur la réponse financière")
                return response.status,json.loads(response.read() or b"null")
        except HTTPError as exc:
            with exc:
                return exc.code,json.loads(exc.read())

    def test_owner_draft_issue_export_and_isolation_over_http(self):
        doc = str(uuid4())
        draft = {"p_entity":self.entity,"p_document":doc,"p_customer":self.customer,"p_kind":"invoice",
                 "p_command":str(uuid4()),"p_revision":0,"p_original":None,"p_content":{
                     "service_date":"2026-12-10","due_date":"2099-12-31","lines":[
                         {"label":"Atelier fictif","unit":"heure","quantity":"2","unit_price":"100",
                          "regime":"training_exempt","vat_rate":"0"}]}}
        self.assertEqual(self.call("rpc/save_draft",self.owner,draft)[0],200)
        request = {"p_entity":self.entity,"p_document":doc,"p_command":str(uuid4()),"p_revision":1}
        status, issued = self.call("rpc/issue_simulation",self.owner,request)
        self.assertEqual((status,issued["number"]),(200,"TEST-1"))
        self.assertEqual(self.call("rpc/issue_simulation",self.owner,request),(200,issued))
        self.assertEqual(self.call("invoice_list",self.other),(200,[]))
        lookup = {"p_entity":self.entity,"p_document":doc}
        self.assertEqual(self.call("rpc/document",self.other,lookup),(200,None))
        self.assertEqual(self.call("rpc/document",self.owner,lookup)[1]["snapshot"]["amounts"]["gross"],200)
        self.assertEqual(self.call("rpc/issue_simulation",self.other,request)[0],403)
        self.assertEqual(self.call("rpc/export_entity",self.owner,{"p_entity":self.entity},aal="aal1")[0],403)
        self.assertEqual(self.call("rpc/export_entity",self.owner,{"p_entity":self.entity})[1]["archives"][0]["document_id"],doc)

    def test_revoke_export_without_waiting_for_session_expiry(self):
        # Two fictional memberships. Reuse the same still-valid local session
        # throughout to verify that each request observes current permissions.
        subject,second=str(uuid4()),str(uuid4())
        with self.pg.connect() as conn:
            conn.execute("insert into auth.users values (%s)",(subject,))
            conn.execute("insert into public.trainers values (%s,%s)",(uuid4(),subject))
            conn.execute("insert into billing.entities values (%s,'trainer','000000002','Atelier B','Rue test','30 jours')",(second,))
            conn.execute("insert into billing.series values (%s,'B-',0,null)",(second,))
            for entity in (self.entity,second):
                conn.execute("insert into billing.memberships values (%s,'trainer',%s,'owner')",(entity,subject))
            conn.execute("insert into billing.pilot_seats values(2,%s,true)",(subject,))
        token=fixture_session(self.secret,subject)
        def export(entity):
            return self.call("rpc/export_entity",payload={"p_entity":entity},token=token)
        def visible():
            return {row["id"] for row in self.call("my_entities",token=token)[1]}
        self.assertEqual(visible(),{self.entity,second})
        self.assertEqual(export(self.entity)[1]["recovery_index"]["entity_id"],self.entity)
        with self.pg.connect() as conn:
            conn.execute("update billing.memberships set permission='reader' where user_id=%s and entity_id=%s",
                         (subject,self.entity))
        self.assertEqual(export(self.entity)[0],403)
        self.assertEqual(visible(),{self.entity,second})
        with self.pg.connect() as conn:
            conn.execute("delete from billing.memberships where user_id=%s and entity_id=%s",(subject,self.entity))
        self.assertEqual(export(self.entity)[0],403)
        self.assertEqual(visible(),{second})
        self.assertEqual(export(second)[1]["recovery_index"]["entity_id"],second)
        with self.pg.connect() as conn:
            conn.execute("delete from auth.users where id=%s",(subject,))
        self.assertEqual(visible(),set())
        self.assertEqual(export(second)[0],403)
        self.assertEqual(export(self.entity)[0],403)
        self.assertEqual(self.call("rpc/export_entity",self.owner,{"p_entity":self.entity})[0],200)

    def test_private_pilot_same_entity_and_live_stop(self):
        # Equivalent owner permissions, distinct decisions for this pilot.
        with self.pg.connect() as conn:
            conn.execute("insert into billing.memberships values (%s,'trainer',%s,'owner')",(self.entity,self.other))
        token=fixture_session(self.secret,self.other)
        def check_hidden():
            self.assertEqual(self.call("pilot_access",token=token),(200,[]))
            self.assertEqual(self.call("my_entities",token=token),(200,[]))
            self.assertEqual(self.call("settings",token=token),(200,[]))
            self.assertEqual(self.call("rpc/export_entity",payload={"p_entity":self.entity},token=token)[0],403)
        try:
            check_hidden()
            self.assertEqual(len(self.call("pilot_access",self.owner)[1]),1)
            with self.pg.connect() as conn:
                conn.execute("insert into billing.pilot_seats values (3,%s,true)",(self.other,))
            status,[access]=self.call("pilot_access",token=token)
            self.assertEqual(status,200)
            self.assertEqual(set(access),{"account_id","trainer_id","entity_id","permission"})
            self.assertEqual((access["account_id"],access["entity_id"],access["permission"]),
                             (self.other,self.entity,"owner"))
            with self.pg.connect() as conn:
                conn.execute("update billing.pilot_control set enabled=false")
            check_hidden()
            self.assertEqual(self.call("pilot_access",self.owner),(200,[]))
            with self.pg.connect() as conn:
                conn.execute("update billing.pilot_control set enabled=true")
                conn.execute("update billing.pilot_seats set enabled=false where user_id=%s",(self.other,))
            check_hidden()
            self.assertEqual(len(self.call("pilot_access",self.owner)[1]),1)
        finally:
            with self.pg.connect() as conn:
                conn.execute("delete from billing.memberships where user_id=%s",(self.other,))
                set_pilot(conn,self.owner)

    def test_api_surface(self):
        self.assertEqual(self.call("my_entities",self.owner)[1][0]["id"],self.entity)
        self.assertEqual(self.call("my_entities",self.other),(200,[]))
        self.assertEqual(self.call("my_entities")[0],401)
        self.assertEqual(self.call("my_entities",self.owner,profile="billing")[0],406)
        for resource in ("archives","memberships","series","events","pilot_seats","pilot_control"):
            self.assertEqual(self.call(resource,self.owner)[0],404,resource)
