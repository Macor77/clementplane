"""Actual GoTrue sign-up, password session and local TOTP. Only the disposable cluster is used."""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import socket
import struct
import subprocess
import time
import unittest
from urllib.request import build_opener,ProxyHandler,Request
from urllib.error import URLError
from uuid import uuid4

from psycopg import sql
from cluster import Cluster, set_pilot
import test_gateway


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE"),"Configurer le binaire GoTrue de recette")
class AuthTest(unittest.TestCase):
    # Reuse the same isolated financial HTTP gateway without inheriting its synthetic-account tests.
    start_gateway=test_gateway.GatewayTest.__dict__["start_gateway"]
    call=test_gateway.GatewayTest.__dict__["call"]

    @classmethod
    def setUpClass(cls):
        cls.pg=Cluster()
        cls.addClassCleanup(cls.pg.close)
        cls.pg.start()
        cls.secret=secrets.token_urlsafe(48)
        password=secrets.token_urlsafe(24)
        with cls.pg.connect() as conn:
            conn.execute(sql.SQL("create role supabase_auth_admin login password {}").format(sql.Literal(password)))
            conn.execute("create role postgres nologin;create schema auth authorization supabase_auth_admin;alter role supabase_auth_admin set search_path=auth,public;grant create on database postgres to supabase_auth_admin")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port=sock.getsockname()[1]
        cls.auth=f"http://127.0.0.1:{port}"
        cls.http=build_opener(ProxyHandler({}))
        binary=Path(os.environ["BILLING_TEST_GOTRUE"]).resolve()
        env={"PATH":os.environ["PATH"],"GOTRUE_DB_DRIVER":"postgres","GOTRUE_DB_DATABASE_URL":f"postgres://supabase_auth_admin:{password}@127.0.0.1:{cls.pg.port}/postgres",
             "GOTRUE_DB_NAMESPACE":"auth","GOTRUE_API_HOST":"127.0.0.1","GOTRUE_API_PORT":str(port),"API_EXTERNAL_URL":cls.auth,
             "GOTRUE_SITE_URL":cls.auth,"GOTRUE_JWT_SECRET":cls.secret,"GOTRUE_JWT_AUD":"authenticated","GOTRUE_JWT_DEFAULT_GROUP_NAME":"authenticated",
             "GOTRUE_EXTERNAL_EMAIL_ENABLED":"true","GOTRUE_MAILER_AUTOCONFIRM":"true","GOTRUE_MFA_TOTP_ENROLL_ENABLED":"true",
             "GOTRUE_MFA_TOTP_VERIFY_ENABLED":"true","GOTRUE_MFA_MAX_ENROLLED_FACTORS":"5","GOTRUE_LOG_LEVEL":"error"}
        log=(cls.pg.base/"auth.log").open("w")
        cls.addClassCleanup(log.close)
        proc=subprocess.Popen([binary],cwd=binary.parent,env=env,stdout=log,stderr=log)
        def stop():
            proc.terminate()
            proc.wait(timeout=15)
        cls.addClassCleanup(stop)
        for _ in range(150):
            if proc.poll() is not None:
                # The fixture log can contain credentials. Expose error class only.
                message=(cls.pg.base/"auth.log").read_text()
                import re
                message=re.sub(r'postgres://[^\s"]+',"[database]",message)
                raise RuntimeError("Démarrage GoTrue : "+message[-450:])
            try:
                with cls.http.open(cls.auth+"/health",timeout=1) as response:
                    if response.status==200: break
            except URLError:
                time.sleep(.1)
        else:
            raise RuntimeError("GoTrue local indisponible")
        cls.pg.install()
        cls.email='recette-'+uuid4().hex+'@example.invalid'
        cls.password=secrets.token_urlsafe(22)
        result=cls.post("/signup",{"email":cls.email,"password":cls.password})
        cls.owner=result["user"]["id"]
        cls.entity=str(uuid4())
        rest_password=secrets.token_urlsafe(24)
        with cls.pg.connect() as conn:
            conn.execute(sql.SQL("create role billing_test_gateway login noinherit password {}").format(sql.Literal(rest_password)))
            conn.execute("grant anon,authenticated to billing_test_gateway")
            conn.execute("insert into trainers values(%s,%s)",(uuid4(),cls.owner))
            conn.execute("insert into billing.entities values(%s,'trainer','000000001','Atelier MFA','Rue de la recette','À réception')",(cls.entity,))
            conn.execute("insert into billing.memberships values(%s,'trainer',%s,'owner')",(cls.entity,cls.owner))
            set_pilot(conn,cls.owner)
        cls.start_gateway(os.environ["BILLING_TEST_POSTGREST"],rest_password)

    @classmethod
    def post(cls,path,data,token=None):
        headers={"Content-Type":"application/json"}
        if token:
            headers["Authorization"]="Bearer "+token
        req=Request(cls.auth+path,data=json.dumps(data).encode(),headers=headers)
        with cls.http.open(req,timeout=10) as response:
            return json.load(response)

    def test_password_then_totp_unlocks_owner_export(self):
        session=self.post("/token?grant_type=password",{"email":self.email,"password":self.password})
        first=session["access_token"]
        export={"p_entity":self.entity}
        self.assertEqual(self.call("rpc/export_entity",payload=export,token=first)[0],403)
        digits="0"*20+"123"
        iban="FR"+str(98-int(digits+"152700")%97).zfill(2)+digits
        bank={"p_entity":self.entity,"p_command":str(uuid4()),"p_revision":0,"p_iban":iban}
        self.assertEqual(self.call("rpc/set_fixture_bank",payload=bank,token=first)[0],403)
        factor=self.post("/factors",{"factor_type":"totp","friendly_name":"Recette isolée"},first)
        endpoint="/factors/"+factor["id"]
        challenge=self.post(endpoint+"/challenge",{},first)["id"]
        secret=factor["totp"]["secret"]
        seed=base64.b32decode(secret+"="*((-len(secret))%8))
        digest=hmac.new(seed,struct.pack(">Q",int(time.time())//30),hashlib.sha1).digest()
        offset=digest[-1]&15
        code=str((struct.unpack(">I",digest[offset:offset+4])[0]&0x7fffffff)%1000000).zfill(6)
        verified=self.post(endpoint+"/verify",{"challenge_id":challenge,"code":code},first)["access_token"]
        self.assertEqual(self.call("rpc/set_fixture_bank",payload=bank,token=verified),(200,1))
        self.assertEqual(self.call("rpc/set_fixture_bank",payload=bank,token=verified),(200,1))
        status,mask=self.call("bank_summary",token=verified)
        self.assertEqual(status,200)
        self.assertEqual(mask,[{"entity_id":self.entity,"revision":1,"suffix":iban[-4:]}])
        status,bundle=self.call("rpc/export_entity",payload=export,token=verified)
        self.assertEqual(bundle["beneficiary_iban"],iban)
        self.assertNotIn(iban,json.dumps(bundle["bank_history"]))
        self.assertEqual((status,bundle["entity"]["id"]),(200,self.entity))
