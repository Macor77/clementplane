-- Un lien de proposition peut être ouvert dans un navigateur où l’OF est
-- déjà connecté. Le marqueur est limité à l'appel de la RPC existante.
alter function public.respond_to_mission_proposal(uuid,text,text)
  set formaplane.response_origin = 'proposal';

-- L'historique reste alimenté par log_mission_trainer_history. Ne pas
-- notifier l'OF d'une réponse qu'il vient de saisir lui-même.
create or replace function notification_private.enqueue_response()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
begin
  if new.statut in ('accepte','refuse') and new.repondu_le is not null
     and (old.statut is distinct from new.statut or old.repondu_le is distinct from new.repondu_le) then
    v_user := auth.uid();
    -- Les RPC formateur précisent le rôle dans la transaction, même si
    -- ce compte est aussi membre de l'OF. Un lien anonyme n'a pas d'UID.
    if v_user is not null
       and current_setting('formaplane.response_origin', true) is distinct from 'proposal'
       and coalesce(current_setting('formaplane.actor_type', true), '') not in ('trainer','system')
       and exists (
         select 1 from public.missions m
         join public.organization_members om on om.organization_id = m.organization_id
         where m.id = new.mission_id and om.user_id = v_user and om.status = 'active'
       ) then
      return new;
    end if;

    insert into public.mission_response_outbox(relation_id,response,responded_at,response_comment)
    values (new.id,new.statut,new.repondu_le,new.response_comment)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function notification_private.enqueue_response() from public, anon, authenticated;
