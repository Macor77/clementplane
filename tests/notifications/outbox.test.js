import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, it, expect } from 'vitest';
let db;
const read = p => readFileSync(p,'utf8');
const org='40000000-0000-0000-0000-000000000001';
const mission='50000000-0000-0000-0000-000000000001';
const trainer='10000000-0000-0000-0000-000000000001';
const organizer='20000000-0000-0000-0000-000000000002';
const uid='20000000-0000-0000-0000-000000000001';
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table email_logs(id uuid primary key,sent_at timestamptz,delivered_at timestamptz,provider_message_id text);
 create table auth.users(id uuid primary key);
 create table profiles(id uuid primary key,first_name text,last_name text);
 create table organizations(id uuid primary key,name text);
 create table organization_members(organization_id uuid,user_id uuid,status text);
 create table missions(id uuid primary key,organization_id uuid);
 create table trainers(id uuid primary key,user_id uuid,prenom text,nom text);
 create table mission_formateurs(id uuid primary key,mission_id uuid default '${mission}',formateur_id uuid references trainers(id),statut text,proposal_token uuid,proposal_expires_at timestamptz,repondu_le timestamptz,response_comment text,commentaire text,affecte_le timestamptz);
 grant select on email_logs to service_role;
 grant select,update on mission_formateurs to authenticated;
 insert into auth.users values ('${organizer}'),('${uid}');
 insert into profiles values ('${organizer}','Morgan','OF'),('${uid}','Alex','Démo');
 insert into organizations values ('${org}','OF Démo');
 insert into missions values ('${mission}','${org}');
 insert into organization_members values ('${org}','${organizer}','active'),('${org}','${uid}','active');
 insert into trainers values ('${trainer}','${uid}','Alex','Démo');`);
 await db.exec(read('supabase/migrations/20260817150000_mission_trainer_history.sql'));
 await db.exec(read('supabase/migrations/20260818143000_mission_history_comments.sql'));
 await db.exec(read('supabase/migrations/20260828081027_secure_mission_proposal_null_expiration.sql'));
 const old=read('supabase/migrations/20260817153000_fix_mission_history_actor_context.sql');
 await db.exec(old.slice(old.indexOf('create or replace function public.respond_to_my_mission_proposal('),old.indexOf('create or replace function public.respond_to_mission_proposal(')));
 await db.exec(read('supabase/migrations/20261022061649_mission_response_outbox.sql'));
 await db.exec(read('supabase/migrations/20261222075500_skip_organization_response_notifications.sql'));
},30000);
afterAll(async()=>{await db?.close()});
it.each(['accepte','refuse'])('keeps the audit trail without mailing an OF entry (%s)', async response => {
 const id = response === 'accepte' ? '30000000-0000-0000-0000-000000000011' : '30000000-0000-0000-0000-000000000012';
 await db.exec(`insert into mission_formateurs(id,formateur_id,statut) values('${id}','${trainer}','proposition_envoyee');
   set request.jwt.claim.sub='${organizer}'; set "request.path"='/mission_formateurs'; set role authenticated;`);
 try {
  await db.query('update mission_formateurs set statut=$1,repondu_le=now() where id=$2',[response,id]);
 } finally { await db.exec('reset role'); }
 const history = await db.query(`select new_status,action,actor_type,actor_user_id from mission_trainer_history
   where mission_formateur_id=$1 and previous_status='proposition_envoyee'`,[id]);
 expect(history.rows).toEqual([{new_status:response,action:response==='accepte'?'accepted':'refused',actor_type:'organization',actor_user_id:organizer}]);
 expect((await db.query('select * from mission_response_outbox where relation_id=$1',[id])).rows).toEqual([]);
});

it('does not send an acceptance notification when the OF unassigns a trainer',async()=>{
 const id='30000000-0000-0000-0000-000000000013';
 await db.exec(`insert into mission_formateurs(id,formateur_id,statut,affecte_le) values('${id}','${trainer}','affecte',now());
   set request.jwt.claim.sub='${organizer}'; set "request.path"='/mission_formateurs'; set role authenticated;
   update mission_formateurs set statut='accepte',affecte_le=null,repondu_le=now() where id='${id}'; reset role;`);
 expect((await db.query('select * from mission_response_outbox where relation_id=$1',[id])).rows).toEqual([]);
});

// The trainer is also an active member of this OF. The response route must win.
it('queues accepted and refused replies from both real RPC paths without a browser notification call',async()=>{
 expect((await db.query("select to_regclass('public.mission_response_outbox') as name")).rows[0].name).toBe('mission_response_outbox');
 for (const [i,connected,response] of [[1,false,'accepte'],[2,false,'refuse'],[3,true,'accepte'],[4,true,'refuse']]) {
 const id=`30000000-0000-0000-0000-00000000000${i}`;
 await db.exec(`insert into mission_formateurs(id,formateur_id,statut,proposal_token,proposal_expires_at) values('${id}','10000000-0000-0000-0000-000000000001','proposition_envoyee','${id}',now()+interval '1 day');
 set request.jwt.claim.sub='${connected?uid:''}';set role ${connected?'authenticated':'anon'};`);
 await db.query(connected?'select respond_to_my_mission_proposal($1,$2,$3)':'select respond_to_mission_proposal($1,$2,$3)',[id,response,'Merci']);
 await db.exec('reset role');
 const event=await db.query("select actor_type from mission_trainer_history where mission_formateur_id=$1 and previous_status='proposition_envoyee'",[id]);
 expect(event.rows).toEqual([{actor_type:connected?'trainer':'system'}]);
 const job=(await db.query('select * from mission_response_outbox where relation_id=$1',[id])).rows[0];
 expect(job.response).toBe(response);expect(job.status).toBe('pending');
 await db.exec(`update mission_formateurs set commentaire='other' where id='${id}'`);
 expect((await db.query('select count(*)::int n from mission_response_outbox where relation_id=$1',[id])).rows[0].n).toBe(1);
 }
});
it('notifies once when the same dual-role user replies as trainer after an OF entry',async()=>{
 const id='30000000-0000-0000-0000-000000000014';
 await db.exec(`insert into mission_formateurs(id,formateur_id,statut) values('${id}','${trainer}','proposition_envoyee');
   set request.jwt.claim.sub='${uid}'; set role authenticated;
   update mission_formateurs set statut='refuse',repondu_le=now() where id='${id}';
   update mission_formateurs set statut='selectionne',repondu_le=null where id='${id}';
   update mission_formateurs set statut='proposition_envoyee',proposal_token='${id}',proposal_expires_at=now()+interval '1 day' where id='${id}';`);
 try {
  await db.query("select respond_to_mission_proposal($1,'accepte','Merci')",[id]);
 } finally { await db.exec('reset role'); }
 expect((await db.query('select response,response_comment from mission_response_outbox where relation_id=$1',[id])).rows)
  .toEqual([{response:'accepte',response_comment:'Merci'}]);
});
it('keeps link replies on a shared browser distinct from later manual entries',async()=>{
 const id='30000000-0000-0000-0000-000000000015';
 await db.exec(`insert into mission_formateurs(id,formateur_id,statut,proposal_token,proposal_expires_at)
   values('${id}','${trainer}','proposition_envoyee','${id}',now()+interval '1 day');
   set request.jwt.claim.sub='${organizer}'; set "request.path"='/mission_formateurs'; set role authenticated;`);
 try {
  await db.transaction(async tx => {
   await tx.exec(`set local "request.path"='/rpc/respond_to_mission_proposal'`);
   await tx.query("select respond_to_mission_proposal($1,'refuse')",[id]);
  });
  await db.query("update mission_formateurs set statut='proposition_envoyee',repondu_le=null where id=$1",[id]);
  await db.query("update mission_formateurs set statut='accepte',repondu_le=now() where id=$1",[id]);
 } finally { await db.exec('reset role'); }
 expect((await db.query('select response from mission_response_outbox where relation_id=$1',[id])).rows)
  .toEqual([{response:'refuse'}]);
});
it('protects jobs and worker RPCs from both browser roles',async()=>{
 for(const role of ['anon','authenticated']){
 await db.exec(`set role ${role}`);
 await expect(db.query('select * from mission_response_outbox')).rejects.toThrow();
 await expect(db.query('select * from claim_mission_response()')).rejects.toThrow();
 await db.exec('reset role');
 }
});
it('claims exclusively, fences stale workers and quarantines uncertain sends instead of duplicating',async()=>{
 await db.exec('set role service_role');
 const j=(await db.query('select * from claim_mission_response()')).rows[0];expect(j).toBeTruthy();
 const second=(await db.query('select * from claim_mission_response()')).rows[0];expect(second.id).not.toBe(j.id);
 expect((await db.query('select start_mission_response_send($1,$2) ok',[j.id,'00000000-0000-0000-0000-000000000000'])).rows[0].ok).toBe(false);
 expect((await db.query('select start_mission_response_send($1,$2) ok',[j.id,j.lock_id])).rows[0].ok).toBe(true);
 await db.exec('reset role');
 await db.query("update mission_response_outbox set locked_at=now()-interval '10 minutes' where id=$1",[j.id]);
 await db.query('select * from claim_mission_response()');
 expect((await db.query('select status from mission_response_outbox where id=$1',[j.id])).rows[0].status).toBe('uncertain');
});
it('reconciles webhook delivery without another provider attempt',async()=>{
 const j=(await db.query("select * from mission_response_outbox where status='uncertain' limit 1")).rows[0];
 await db.query('insert into email_logs(id,delivered_at) values($1,now())',[j.id]);
 await db.query('select * from claim_mission_response()');
 expect((await db.query('select status from mission_response_outbox where id=$1',[j.id])).rows[0].status).toBe('sent');
});
it('rolls back the queued job with the business transaction and creates a fresh job for a new reply',async()=>{
 const id='30000000-0000-0000-0000-000000000001';
 await db.exec(`set request.jwt.claim.sub='';
   update mission_formateurs set statut='proposition_envoyee',repondu_le=null where id='${id}'`);
 const before=(await db.query('select count(*)::int n from mission_response_outbox')).rows[0].n;
 await db.exec(`begin;select respond_to_mission_proposal('${id}','refuse');rollback;`);
 expect((await db.query('select count(*)::int n from mission_response_outbox')).rows[0].n).toBe(before);
 await db.query("select respond_to_mission_proposal($1,'refuse')",[id]);
 expect((await db.query('select count(*)::int n from mission_response_outbox')).rows[0].n).toBe(before+1);
});
it('caps retry attempts and rejects stale completion',async()=>{
 const j=(await db.query('select * from claim_mission_response()')).rows[0];
 await db.query('update mission_response_outbox set attempts=6 where id=$1',[j.id]);
 expect((await db.query('select finish_mission_response($1,$2,$3,$4,$5) ok',[j.id,j.lock_id,'pending','429',120])).rows[0].ok).toBe(true);
 expect((await db.query('select status from mission_response_outbox where id=$1',[j.id])).rows[0].status).toBe('failed');
 expect((await db.query('select finish_mission_response($1,$2,$3) ok',[j.id,j.lock_id,'sent'])).rows[0].ok).toBe(false);
});
