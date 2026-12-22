import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';

const sql = name => readFileSync(`supabase/migrations/${name}.sql`, 'utf8');
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const db = new PGlite();
const rows = async (statement, params) => (await db.query(statement, params)).rows;
const pending = () => rows('select * from get_pending_mission_change_for_organization($1)', [uuid(5)]);
const propose = async id => (await rows('select create_mission_proposal($1) token', [uuid(id)]))[0].token;
const respond = token => rows("select respond_to_mission_proposal($1,'accepte')", [token]);
const assign = () => rows('select * from assign_mission_trainer($1,$2)', [uuid(5), uuid(3)]);
const change = async () => (await rows(`
  select request_mission_change($1, '{}', '{"formation":"SST"}',
    '[{"date":"2030-01-15","heure_debut":"09:00","heure_fin":"12:30"}]') request_id
`, [uuid(5)]))[0].request_id;

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create table auth.users(id uuid primary key);
    create table organization_members(organization_id uuid,user_id uuid,status text);
    create table profiles(id uuid,first_name text,last_name text);
    create table organizations(id uuid primary key,name text,legal_name text);
    create table trainers(id uuid primary key,user_id uuid,prenom text,nom text);
    create table missions(id uuid primary key,organization_id uuid,statut text,intitule text,formation text,
      client text,lieu text,adresse text,code_postal text,ville text,cout_formateur numeric,code_interne text,
      commentaire text,competences text[],materiel text[],prix_vente numeric);
    create table mission_dates(mission_id uuid,date date,heure_debut time,heure_fin time);
    create table mission_formateurs(id uuid primary key,mission_id uuid,formateur_id uuid,statut text,
      propose_le timestamptz,affecte_le timestamptz,repondu_le timestamptz,response_comment text,withdrawal_comment text,
      commentaire text,proposal_token uuid,proposal_expires_at timestamptz,proposal_viewed_at timestamptz);
    create table mission_trainer_history(mission_id uuid,trainer_id uuid,mission_formateur_id uuid,action text,
      previous_status text,new_status text,actor_user_id uuid,actor_type text,actor_display_name text,
      actor_organization_id uuid,actor_organization_name text,details jsonb,created_at timestamptz default now());
    insert into auth.users values('${uuid(2)}');
    insert into organization_members values('${uuid(1)}','${uuid(2)}','active');
    insert into organizations values('${uuid(1)}','OF Démo',null);
    insert into trainers values('${uuid(3)}','${uuid(13)}','Alex','Démo'),('${uuid(4)}','${uuid(14)}','Sam','Démo');
    insert into missions(id,organization_id,statut) values('${uuid(5)}','${uuid(1)}','a_pourvoir');
    insert into mission_dates values('${uuid(5)}','2030-01-15','09:00','17:00');
    insert into mission_formateurs(id,mission_id,formateur_id,statut,proposal_token,proposal_viewed_at)
      values('${uuid(6)}','${uuid(5)}','${uuid(3)}','accepte','${uuid(10)}',now());
    select set_config('request.jwt.claim.sub','${uuid(2)}',false);
  `);
  for (const migration of [
    '20260818113000_mission_change_revalidation', '20260818130000_mission_change_revalidation_v2',
    '20260820123000_mission_change_public_revalidation', '20260820143000_revalidation_assignment_closure',
    '20260820150000_mission_change_contact_channel', '20260820170000_restore_availability_after_cancellation',
    '20260828081027_secure_mission_proposal_null_expiration', '20261023094201_manual_mission_revalidation',
  ]) await db.exec(sql(migration));
  await db.exec(sql('20260828071643_secure_security_definer_rpc_access').split('-- Remove anonymous access')[0]);
  // Les deux tables de revalidation ont RLS sans accès direct, comme en production.
  await db.exec(`
    grant select, update on mission_change_requests, mission_change_request_trainers to authenticated;
    grant select, insert, update, delete on mission_formateurs to authenticated;
    alter table mission_formateurs enable row level security;
    create policy fixture_of on mission_formateurs to authenticated
      using (current_setting('request.jwt.claim.sub') = '${uuid(2)}' and mission_id = '${uuid(5)}');
  `);
  await db.exec(sql('20261222073500_close_obsolete_revalidations'));
}, 30000);

beforeEach(() => db.exec('begin'));
afterEach(() => db.exec('rollback'));
afterAll(() => db.close());

test.each(['reset', 'remove'])('%s puis nouvelle proposition acceptée aux horaires modifiés', async action => {
  const request = await change();
  await db.exec(`
    update mission_change_request_trainers set public_response_token='${uuid(11)}', public_link_created_at=now();
    set local role authenticated;
  `);
  const reset = action === 'reset';
  await db.exec(reset
    ? "update mission_formateurs set statut='selectionne',propose_le=null,repondu_le=null"
    : `delete from mission_formateurs;
       insert into mission_formateurs(id,mission_id,formateur_id,statut)
       values('${uuid(7)}','${uuid(5)}','${uuid(3)}','selectionne')`);
  expect(await pending()).toEqual([]);
  expect(await rows('select proposal_token,proposal_viewed_at from mission_formateurs'))
    .toEqual([{proposal_token:null,proposal_viewed_at:null}]);
  const token = await propose(reset ? 6 : 7);
  expect(token).not.toBe(uuid(10));
  expect(await rows('select statut from mission_formateurs')).toEqual([{ statut:'proposition_envoyee' }]);
  await db.exec('savepoint before_acceptance');
  await expect(assign()).rejects.toThrow(/doit avoir accepté/);
  await db.exec('rollback to before_acceptance');
  await db.exec('set local role anon');
  await respond(token);
  await db.exec('set local role authenticated');
  expect((await assign())[0].statut).toBe('affecte');
  await db.exec('reset role');
  expect(await rows('select status from mission_change_requests where id=$1', [request])).toEqual([{status:'applied'}]);
  expect(await rows('select response_status,public_response_token from mission_change_request_trainers'))
    .toEqual([{response_status:'cancelled',public_response_token:null}]);
  expect(await rows('select action from mission_trainer_history')).toEqual([{action:'change_requested'}]);
  expect(await rows('select heure_fin from mission_dates')).toEqual([{heure_fin:'12:30:00'}]);
});

test.each(['sms','other'])('%s seul ne vaut pas accord, la confirmation OF explicite débloque la bonne personne', async channel => {
  const request = await change();
  await db.exec('set local role authenticated');
  await rows("select record_mission_change_contact($1,$2,'Confirmation à venir')", [request,channel]);
  expect((await pending())[0].trainer_responses[0].response_status).toBe('pending');
  await db.exec('savepoint before_assignment');
  await expect(assign()).rejects.toThrow(/nouvelles conditions/);
  await db.exec('rollback to before_assignment');
  await rows("select confirm_mission_change_for_organization($1,$2,$3,'Accord reçu')", [request,uuid(3),channel]);
  expect(await pending()).toEqual([]);
  expect((await assign())[0].statut).toBe('affecte');
});

test('la clôture reste individuelle et une nouvelle proposition ne récupère pas l’ancienne demande', async () => {
  await db.exec(`insert into mission_formateurs(id,mission_id,formateur_id,statut)
    values('${uuid(8)}','${uuid(5)}','${uuid(4)}','accepte')`);
  await change();
  await db.exec(`set local role authenticated;
    update mission_formateurs set statut='selectionne' where id='${uuid(6)}'`);
  const responses = (await pending())[0].trainer_responses;
  expect(responses.find(r => r.trainer_id === uuid(3)).response_status).toBe('cancelled');
  expect(responses.find(r => r.trainer_id === uuid(4)).response_status).toBe('pending');
  await respond(await propose(6));
  await db.exec(`select set_config('request.jwt.claim.sub','${uuid(13)}',true)`);
  expect(await rows('select * from get_my_pending_mission_change($1)', [uuid(5)])).toEqual([]);
  expect(await rows('delete from mission_formateurs returning id')).toEqual([]);
  await db.exec(`select set_config('request.jwt.claim.sub','${uuid(2)}',true)`);
  expect((await assign())[0].statut).toBe('affecte');
  expect(await pending()).toEqual([]);
  await db.exec('reset role');
  expect(await rows('select response_status from mission_change_request_trainers where trainer_id=$1',[uuid(4)]))
    .toEqual([{response_status:'unavailable'}]);
});

test('un accord déjà donné reste historisé sans apparaître sur la proposition suivante', async () => {
  await db.exec(`insert into mission_formateurs(id,mission_id,formateur_id,statut)
    values('${uuid(8)}','${uuid(5)}','${uuid(4)}','accepte')`);
  const request = await change();
  await rows("select confirm_mission_change_for_organization($1,$2,'sms')", [request,uuid(3)]);
  const mine = () => rows('select response_status from get_my_pending_mission_change($1)',[uuid(5)]);
  await db.exec(`select set_config('request.jwt.claim.sub','${uuid(13)}',true)`);
  expect(await mine()).toEqual([{response_status:'accepted'}]);
  await db.exec(`
    select set_config('request.jwt.claim.sub','${uuid(2)}',true);
    update mission_formateurs set statut='selectionne', propose_le=null where id='${uuid(6)}';
    -- Chaque action de l'application est une transaction séparée.
    update mission_change_requests set created_at=now()-interval '1 minute';
  `);
  await respond(await propose(6));
  expect((await pending())[0].trainer_responses.find(t => t.trainer_id === uuid(3)).response_status).toBe('accepted');
  await db.exec(`select set_config('request.jwt.claim.sub','${uuid(13)}',true)`);
  expect(await mine()).toEqual([]);
});

test('le désistement clôture la demande sans fabriquer d’accord', async () => {
  await change();
  await db.exec("update mission_formateurs set statut='desiste'");
  expect(await pending()).toEqual([]);
  expect(await rows('select response_status from mission_change_request_trainers')).toEqual([{response_status:'cancelled'}]);
});

test('une annulation de mission reste distincte d’une réinitialisation', async () => {
  await change();
  await db.exec("update mission_formateurs set statut='annule'");
  expect((await pending())[0].trainer_responses[0].response_status).toBe('pending');
});
