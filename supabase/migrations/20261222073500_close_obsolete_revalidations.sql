-- Une revalidation porte sur un engagement précis, pas sur les futures
-- propositions du même formateur. Aucun rattrapage global des données.
create or replace function public.guard_mission_revalidation()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_request uuid;
  v_target uuid;
  v_organization uuid;
  v_status text := 'cancelled';
begin
  if tg_op = 'UPDATE' then
    if new.statut is not distinct from old.statut
       or new.statut not in ('selectionne','desiste','mission_pourvue','affecte') then
      return new;
    end if;
    if new.statut = 'selectionne' then
      -- create_mission_proposal réutilise le jeton s'il existe encore.
      new.proposal_token := null;
      new.proposal_expires_at := null;
      new.proposal_viewed_at := null;
    elsif new.statut = 'mission_pourvue' then
      v_status := 'unavailable';
    end if;
  end if;

  -- request_mission_change verrouille cette mission avant de créer ses cibles.
  select m.organization_id into v_organization
  from public.missions m where m.id = old.mission_id for share nowait;

  -- La relation est déjà verrouillée. Si une réponse concurrente détient
  -- la cible ou la demande, interrompre l'opération sans ignorer la cible.
  select t.id, r.id into v_target, v_request
  from public.mission_change_requests r
  join public.mission_change_request_trainers t on t.change_request_id = r.id
  where r.mission_id = old.mission_id and r.organization_id = v_organization
    and r.status = 'pending' and t.response_status = 'pending'
    and t.mission_formateur_id = old.id and t.trainer_id = old.formateur_id
  for update of t nowait;

  if found then
    perform 1 from public.mission_change_requests
    where id = v_request and status = 'pending' for update nowait;

    if found then
      -- Une modification peut avoir été enregistrée après la lecture de la fiche.
      if tg_op = 'UPDATE' and new.statut = 'affecte' then
        raise exception 'Le formateur doit accepter les nouvelles conditions avant son affectation.';
      end if;

      update public.mission_change_request_trainers
      set response_status = v_status, responded_at = now(),
          public_response_token = null, public_link_created_at = null
      where id = v_target and response_status = 'pending';

      -- Les nouvelles conditions sont déjà appliquées. Seul le suivi se termine.
      update public.mission_change_requests r
      set status = 'applied', resolved_at = now()
      where r.id = v_request and r.status = 'pending' and not exists (
        select 1 from public.mission_change_request_trainers t
        where t.change_request_id = r.id and t.response_status = 'pending'
      );
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
exception when lock_not_available then
  raise exception 'Cette mission est en cours de modification. Actualisez la fiche et réessayez.';
end;
$$;

revoke all on function public.guard_mission_revalidation() from public, anon, authenticated;
create trigger guard_mission_revalidation
  before delete or update of statut on public.mission_formateurs
  for each row execute function public.guard_mission_revalidation();

-- En cas de réponses multiples, la fiche formateur ne doit pas présenter
-- une demande clôturée comme un refus sur la nouvelle proposition.
create or replace function public.get_my_pending_mission_change(p_mission_id uuid)
returns table (
  request_id uuid, request_status text, created_at timestamptz,
  previous_status text, response_status text, response_comment text,
  previous_mission jsonb, proposed_mission jsonb,
  previous_dates jsonb, proposed_dates jsonb, organization_name text
)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.status, r.created_at, rt.previous_status, rt.response_status,
    rt.response_comment, r.previous_mission, r.proposed_mission,
    r.previous_dates, r.proposed_dates, o.name
  from public.mission_change_requests r
  join public.mission_change_request_trainers rt on rt.change_request_id = r.id
  join public.mission_formateurs mf on mf.id = rt.mission_formateur_id
    and mf.mission_id = r.mission_id and mf.formateur_id = rt.trainer_id
  join public.trainers t on t.id = rt.trainer_id
  left join public.organizations o on o.id = r.organization_id
  where r.mission_id = p_mission_id and r.status = 'pending'
    and (rt.response_status = 'pending' or (
      rt.response_status in ('accepted','refused')
      and mf.statut <> 'selectionne' and (mf.propose_le is null or mf.propose_le <= r.created_at)
    ))
    and t.user_id = auth.uid()
  order by r.created_at desc
  limit 1;
$$;
revoke all on function public.get_my_pending_mission_change(uuid) from public, anon;
grant execute on function public.get_my_pending_mission_change(uuid) to authenticated;
