-- Regroupe deux lectures déjà accessibles au formateur connecté.
-- Aucune écriture, aucun nouveau droit sur les tables ou compte technique.
create or replace function public.get_my_navigation_revalidations()
returns table(mission_id uuid, request_id uuid, response_status text)
language sql stable security invoker set search_path = '' as $$
  select p.mission_id, c.request_id, c.response_status
  from public.get_my_mission_proposals() as p
  cross join lateral public.get_my_pending_mission_change(p.mission_id) as c
  where p.status in ('accepte','affecte') and c.response_status = 'pending'
$$;
revoke all on function public.get_my_navigation_revalidations() from public, anon;
grant execute on function public.get_my_navigation_revalidations() to authenticated;
