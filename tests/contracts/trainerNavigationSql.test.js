import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from 'vitest';

test('la lecture groupée conserve les résultats des deux RPC autorisées, par identité', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create table fixture(user_id text, mission_id uuid, request_id uuid, status text, response_status text);
      insert into fixture values
        ('a','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','affecte','pending'),
        ('b','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012','accepte','pending'),
        ('a','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000013','affecte','accepted');
      create function public.get_my_mission_proposals() returns table(mission_id uuid,status text)
      language sql security definer as $$select f.mission_id,f.status from public.fixture f where user_id=current_setting('fixture.uid')$$;
      create function public.get_my_pending_mission_change(uuid) returns table(request_id uuid,response_status text)
      language sql security definer as $$select f.request_id,f.response_status from public.fixture f where user_id=current_setting('fixture.uid') and mission_id=$1$$;`);
    await db.exec(readFileSync('supabase/migrations/20261203173000_trainer_navigation_revalidations.sql','utf8'));
    const result = () => db.query('select * from public.get_my_navigation_revalidations()');
    await db.exec("set role authenticated; set fixture.uid='a'");
    expect((await result()).rows.map(row=>row.mission_id)).toEqual(['00000000-0000-4000-8000-000000000001']);
    await db.exec("set fixture.uid='b'");
    expect((await result()).rows.map(row=>row.mission_id)).toEqual(['00000000-0000-4000-8000-000000000002']);
    await db.exec('reset role; set role anon');
    await expect(result()).rejects.toThrow(/permission denied/);
  } finally { await db.close(); }
});
