"""Boot the disposable PostgREST fixture, build the local app and drive the real billing UI."""
import base64
import hashlib
import hmac
import json
import os
import subprocess
import time
from uuid import uuid4

from cluster import ROOT
from test_gateway import GatewayTest


def run():
    try:
        GatewayTest.setUpClass()
        fixture=GatewayTest
        mission,assignment,org=[str(uuid4()) for _ in range(3)]
        with fixture.pg.connect() as conn:
            conn.execute("update billing.entities set routing_address=siren,recovery_notice='Indemnité de test',penalty_notice='Pénalités de test',discount_notice='Sans escompte',french_services=true,reform_group='large_eti',tax_basis='cash' where id=%s",(fixture.entity,))
            conn.execute("update billing.customers set fiscal_verified=true,siren='000000001',routing_address='000000001' where entity_id=%s",(fixture.entity,))
            trainer=str(conn.execute("select id from trainers where user_id=%s",(fixture.owner,)).fetchone()[0])
            conn.execute("insert into organizations values(%s,'Client fictif')",(org,))
            conn.execute("insert into missions values(%s,%s,'Atelier OF fictif','Mission OF',180)",(assignment,org))
            conn.execute("insert into mission_formateurs values(%s,%s,'affecte')",(assignment,trainer))
            conn.execute("insert into trainer_personal_missions values(%s,%s,%s,'Atelier mobile','Mission fictive','Client fictif','day',200,jsonb_build_array(jsonb_build_object('date','2026-12-10')),'confirmed','Chelles','77500')",
                         (mission,fixture.owner,trainer))
        def encode(data):
            return base64.urlsafe_b64encode(data).rstrip(b"=")
        claims={"role":"authenticated","sub":fixture.owner,"aal":"aal2","exp":int(time.time())+600}
        head=encode(b'{"alg":"HS256","typ":"JWT"}')+b"."+encode(json.dumps(claims).encode())
        token=(head+b"."+encode(hmac.new(fixture.secret.encode(),head,hashlib.sha256).digest())).decode()
        directory=fixture.pg.base/"site"
        env=dict(os.environ,VITE_BILLING_FIXTURE="true",VITE_SUPABASE_URL="http://127.0.0.1:55321",
                 VITE_SUPABASE_ANON_KEY="billing-fixture",VITE_DOSSIER_ENABLED="false")
        subprocess.run(["npm","run","build","--","--outDir",str(directory)],env=env,cwd=ROOT,check=True)
        env.update(BILLING_TRIAL_GATEWAY=fixture.base,BILLING_TRIAL_OWNER=fixture.owner,BILLING_TRIAL_TOKEN=token,
                   BILLING_TRIAL_TRAINER=trainer,BILLING_TRIAL_MISSION=mission,BILLING_TRIAL_ASSIGNMENT=assignment,BILLING_TRIAL_SITE=str(directory))
        subprocess.run(["node","tests/billing/browser_trial.mjs"],cwd=ROOT,env=env,check=True)
    finally:
        GatewayTest.doClassCleanups()


if __name__=="__main__":
    run()
