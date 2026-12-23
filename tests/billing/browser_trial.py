"""Boot the disposable PostgREST fixture, build the local app and drive the real billing UI."""
import base64
from contextlib import ExitStack
from datetime import timedelta
import hashlib
import hmac
import json
import os
import subprocess
import sys
from threading import Event, Thread
import time
from uuid import uuid4

from psycopg.types.json import Jsonb

from cluster import ROOT, Cluster
from test_gateway import GatewayTest


def provider_return(fixture,second):
    """Fixed operator operation on the disposable database. No parameters from the page."""
    with fixture.pg.connect() as conn:
        entity=fixture.entity
        [(document,reference,digest)]=conn.execute("""
            select document_id,id,encode(sha256,'hex') from billing.dispatches
            where entity_id=%s and plan->>'channel'='platform' and state='simulated'""",(entity,)).fetchall()
        pair=(entity,document)
        amount=45 if second else 75
        [(day,)]=conn.execute("""select data->>'date' from billing.actions
            where entity_id=%s and document_id=%s and kind='payment'
            and (data->>'amount')::numeric=%s""",(*pair,amount)).fetchall()
        if not second:
            conn.execute("insert into billing.sandbox_companies values(%s,7)",(entity,))
        def single(sql,params):
            return conn.execute("select billing."+sql,params).fetchone()[0]
        if not second and not single("claim_sandbox_attempt(%s,%s,7,%s,%s)",(*pair,digest,reference)):
            raise AssertionError("Unexpected second attempt")
        if not second and not single("save_sandbox_receipt(%s,%s,7,%s,%s,'submitted',315)",(*pair,reference,digest)):
            raise AssertionError("Missing receipt")
        sync=single("begin_sandbox_sync(%s,%s,7,%s,315)",(*pair,reference))
        if sync["afterId"]!=(105 if second else 0):
            raise AssertionError("Unexpected history position")
        codes=["fr:212"] if second else ["api:uploaded","fr:200","fr:201","fr:203","fr:202","fr:212"]
        first=106 if second else 100
        events=[{"providerEventId":first+i,"code":code,"occurredAt":f"{day}T08:13:0{first+i-100}Z"}
                for i,code in enumerate(codes)]
        events[-1]["paymentDigest"]=hashlib.sha256(f"fr:212|EUR|MEN|{day}|2000:{amount*100}".encode()).hexdigest()
        page={**sync,"companyId":7,"externalId":str(reference),"providerDocumentId":315,"events":events,"hasMore":False}
        cursor=single("save_sandbox_page(%s,%s,%s)",(*pair,Jsonb(page)))
        if cursor!=(106 if second else 105) or not single("finish_sandbox_sync(%s,%s,%s,%s)",(*pair,sync["runId"],cursor)):
            raise AssertionError("Incomplete history")


def restore_pdf_copies(fixture):
    """Compare the exact application files, without installing a PDF worker on the target."""
    from datetime import date
    from services.billing.fixture_vault import FixtureVault

    def originals(cluster):
        with cluster.connect(role="authenticated", user=fixture.owner) as conn:
            rows = conn.execute("""select number,billing_api.document_pdf(entity_id,id)
                from billing.documents where entity_id=%s and status='issued'
                and snapshot->'pdf_archive'='1'::jsonb""",(fixture.entity,)).fetchall()
        copies = {}
        for number, row in rows:
            pdf = base64.b64decode(row["base64"])
            if row["state"]!="ready" or row["number"]!=number or hashlib.sha256(pdf).hexdigest()!=row["sha256"]:
                raise AssertionError("Unexpected archived PDF")
            copies[number] = pdf
        return copies

    before = originals(fixture.pg)
    if not {"TEST-1","TEST-2","TEST-3","TEST-4"}.issubset(before):
        raise AssertionError("Missing PDF before recovery")
    vault = FixtureVault(":memory:", os.urandom(32))
    target = Cluster()
    try:
        source = fixture.pg.base/"pdf-trial.dump"
        fixture.pg.tool("pg_dump","-Fc","-f",source,"postgres")
        vault.archive("cluster","billing",date.today(),source.read_bytes())
        source.unlink()
        target.start()
        with target.connect() as conn:
            conn.execute("""create role anon nologin; create role authenticated nologin;
                create role service_role nologin bypassrls;
                create role billing_writer nologin noinherit nobypassrls;
                create role billing_evidence_worker nologin noinherit nobypassrls;
                create role billing_report_worker nologin noinherit nobypassrls;
                create role billing_pdf_worker nologin noinherit nobypassrls;""")
        restored = target.base/"restored.dump"
        restored.write_bytes(vault.restore("cluster","billing"))
        target.tool("pg_restore","--exit-on-error","--single-transaction","-d","postgres",restored)
        if originals(target)!=before:
            raise AssertionError("PDF bytes changed during restore")
        print("PASS restauration sur un autre serveur · PDF de facture et d’avoir conservés sans nouvelle génération.")
    finally:
        target.close()
        vault.close()


def run():
    sys.path.insert(0,str(ROOT))
    from services.billing.pdf_worker import run_local_worker
    from evidence_lab import serve_intake
    resources = ExitStack()
    stop = Event()
    renderer = None
    try:
        GatewayTest.setUpClass()
        fixture=GatewayTest
        mission,assignment,org,example,second=[str(uuid4()) for _ in range(5)]
        with fixture.pg.connect() as conn:
            conn.execute("insert into billing.pdf_issuers values (%s)", (fixture.entity,))
            conn.execute("update billing.entities set routing_address=siren,recovery_notice='Indemnité de test',penalty_notice='Pénalités de test',discount_notice='Sans escompte',french_services=true,reform_group='large_eti',tax_basis='cash' where id=%s",(fixture.entity,))
            conn.execute("update billing.customers set fiscal_verified=true,siren='000000001',routing_address='000000001' where entity_id=%s",(fixture.entity,))
            conn.execute("""insert into billing.fixture_recipient_entries(entity_id,siren,address,active)
                select %s,siren,address,active from (values
                ('000000009','000000009',true),('000000009','000000009_OLD',false),
                ('000000010','000000010_FORMATION',true),('000000010','000000010_COMPTA',true),
                ('000000010','000000010_OLD',false),('000000011','000000011',false))
                as sample(siren,address,active)""",(fixture.entity,))
            # Public directory sample. Consultation and drafting only.
            conn.execute("""insert into billing.customers (entity_id,id,legal_name,address,siren)
                       values (%s,%s,'SUPER PDP · exemple public','Fiche sans facturation','853322915')""",
                         (fixture.entity,example))
            trainer=str(conn.execute("select id from trainers where user_id=%s",(fixture.owner,)).fetchone()[0])
            conn.execute("insert into organizations values(%s,'Client fictif')",(org,))
            conn.execute("insert into missions values(%s,%s,'Atelier OF fictif','Mission OF',180)",(assignment,org))
            conn.execute("insert into mission_formateurs values(%s,%s,'affecte')",(assignment,trainer))
            conn.execute("insert into trainer_personal_missions values(%s,%s,%s,'Atelier mobile','Mission fictive','Client fictif','day',200,jsonb_build_array(jsonb_build_object('date','2026-12-10')),'confirmed','Chelles','77500')",
                         (mission,fixture.owner,trainer))
        def encode(data):
            return base64.urlsafe_b64encode(data).rstrip(b"=")
        def local_session(user):
            claims={"role":"authenticated","sub":user,"aal":"aal2","session_id":str(uuid4()),"exp":int(time.time())+600}
            head=encode(b'{"alg":"HS256","typ":"JWT"}')+b"."+encode(json.dumps(claims).encode())
            return (head+b"."+encode(hmac.new(fixture.secret.encode(),head,hashlib.sha256).digest())).decode()
        token=local_session(fixture.owner)
        with fixture.pg.connect() as conn:
            other_trainer=str(conn.execute("select id from trainers where user_id=%s",(fixture.other,)).fetchone()[0])
        directory=fixture.pg.base/"site"
        mode="public" if os.environ.get("BILLING_TEST_PUBLIC_DIRECTORY")=="1" else "recorded"
        env=dict(os.environ,VITE_BILLING_DIRECTORY_MODE=mode,VITE_BILLING_FIXTURE="true",VITE_SUPABASE_URL="http://127.0.0.1:55321",
                 VITE_SUPABASE_ANON_KEY="billing-fixture",VITE_DOSSIER_ENABLED="false")
        subprocess.run(["npm","run","build","--","--outDir",str(directory)],env=env,cwd=ROOT,check=True)
        env.update(BILLING_TRIAL_ENTITY=fixture.entity,BILLING_TRIAL_SECOND=second,BILLING_TRIAL_EXAMPLE=example,
                   BILLING_TRIAL_GATEWAY=fixture.base,BILLING_TRIAL_OWNER=fixture.owner,BILLING_TRIAL_TOKEN=token,
                   BILLING_TRIAL_OTHER=fixture.other,BILLING_TRIAL_OTHER_TOKEN=local_session(fixture.other),
                   BILLING_TRIAL_OTHER_TRAINER=other_trainer,BILLING_TRIAL_TRAINER=trainer,BILLING_TRIAL_MISSION=mission,BILLING_TRIAL_ASSIGNMENT=assignment,BILLING_TRIAL_SITE=str(directory))
        if os.environ.get("BILLING_TEST_CLAMD") or "BILLING_TEST_CLAM_DEFINITIONS" in os.environ:
            from scan_lab import ScannerLab
            lab = resources.enter_context(ScannerLab())
            if not lab.official:
                lab.age = timedelta(hours=1)
            scan = lab.scan
        else:
            # Browser-only fixture, no general upload acceptance. Tests of real
            # clamd and the parser run separately in the isolated server job.
            def scan(raw, kind):
                with fixture.pg.connect() as conn:
                    return kind == "application/pdf" and conn.execute("""
                        select exists(select from billing.pdf_copies
                                      where entity_id=%s and content=%s)""", (fixture.entity, raw)).fetchone()[0]
        env["BILLING_TRIAL_EVIDENCE"] = resources.enter_context(serve_intake(fixture.pg, fixture.base, scan))
        renderer = Thread(target=run_local_worker, args=(fixture.pg.connect, [fixture.entity], stop, 0.3), daemon=True)
        renderer.start()
        with subprocess.Popen(["node","tests/billing/browser_trial.mjs"],cwd=ROOT,env=env,
                              stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as client:
            try:
                requested=0
                toggles=["OFF","ON","OFF","ON","OFF","ON"]
                directory_switches=["OFF","ON"]
                issuers=["ON","OFF"]
                for line in client.stdout:
                    if line.startswith("FIXTURE_ISSUERS_"):
                        state=line.strip().removeprefix("FIXTURE_ISSUERS_")
                        if not issuers or state!=issuers.pop(0):
                            raise AssertionError("Unexpected change to the test issuers")
                        with fixture.pg.connect() as conn:
                            if state=="ON":
                                conn.execute("""insert into billing.entities(id,kind,siren,legal_name,address,default_terms)
                                    values (%s,'trainer','000000099','Atelier fictif','Rue test','30 jours')""",
                                             (second,))
                                conn.execute("insert into billing.memberships values (%s,'trainer',%s,'owner')",
                                             (second,fixture.owner))
                                conn.execute("insert into billing.series values (%s,'ALT-',0,null,4)",(second,))
                                conn.execute("""insert into billing.customers (entity_id,id,legal_name,address)
                                    values (%s,%s,'Client fictif','Adresse secondaire')""",(second,fixture.customer))
                            else:
                                changed=conn.execute("delete from billing.memberships where entity_id=%s and user_id=%s",
                                                     (second,fixture.owner))
                                if changed.rowcount!=1:
                                    raise AssertionError("Missing second membership")
                        client.stdin.write("COMMITTED\n")
                        client.stdin.flush()
                        continue
                    if line.startswith("FIXTURE_DIRECTORY_"):
                        state=line.strip().removeprefix("FIXTURE_DIRECTORY_")
                        if not directory_switches or state!=directory_switches.pop(0):
                            raise AssertionError("Unexpected change to the fixture recipient")
                        with fixture.pg.connect() as conn:
                            changed=conn.execute("""update billing.fixture_recipient_entries set active=%s
                                where entity_id=%s and siren='000000010' and address='000000010_FORMATION'""",
                                (state=="ON",fixture.entity))
                            if changed.rowcount!=1:
                                raise AssertionError("Missing address")
                        client.stdin.write("COMMITTED\n")
                        client.stdin.flush()
                        continue
                    if line.startswith("FIXTURE_PILOT_"):
                        state=line.strip().removeprefix("FIXTURE_PILOT_")
                        if not toggles or state!=toggles.pop(0):
                            raise AssertionError("Unexpected change to the test account")
                        with fixture.pg.connect() as conn:
                            changed=conn.execute("update billing.pilot_seats set enabled=%s where user_id=%s and slot=1",
                                                 (state=="ON",fixture.owner))
                            if changed.rowcount!=1:
                                raise AssertionError("Missing pilot seat")
                        client.stdin.write("COMMITTED\n")
                        client.stdin.flush()
                        continue
                    if line.strip()!="FIXTURE_PAYMENT_RETURN":
                        print(line,end="",flush=True)
                        continue
                    if requested>=2:
                        raise AssertionError("Unexpected additional signal")
                    provider_return(fixture,second=requested==1)
                    requested+=1
                    client.stdin.write("COMMITTED\n")
                    client.stdin.flush()
                if client.wait()!=0 or requested!=2 or toggles or directory_switches or issuers:
                    raise AssertionError("Browser trial incomplete")
            finally:
                if client.poll() is None:
                    client.terminate()
        stop.set()
        renderer.join(timeout=35)
        if renderer.is_alive():
            raise AssertionError("Renderer still active")
        restore_pdf_copies(fixture)
    finally:
        stop.set()
        if renderer is not None and renderer.is_alive():
            renderer.join(timeout=35)
        resources.close()
        GatewayTest.doClassCleanups()


if __name__=="__main__":
    run()
