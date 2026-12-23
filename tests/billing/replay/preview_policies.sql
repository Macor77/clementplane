-- Only the isolated preview schema. Keep every object and grant in the live schema intact.
-- Session identity is constant for one statement. Organization membership,
-- history joins and trainer ownership still depend on the row being examined.
do $qa_policies$
begin
  if current_user <> 'postgres'
     or to_regnamespace('cp_rehearsal') is null
     or exists(select from pg_class where relnamespace='public'::regnamespace)
     or (select count(*) from pg_class where relnamespace='cp_rehearsal'::regnamespace
         and relkind='r' and relrowsecurity)<>44
     or (select count(*) from pg_policies where schemaname='cp_rehearsal'
         and permissive='PERMISSIVE' and roles=array['authenticated']::name[]
         and (tablename,cmd) in (('profiles','SELECT'),('profiles','UPDATE'),
             ('formateurs','SELECT'),('formateurs','UPDATE'),('mission_trainer_history','SELECT'),
             ('trainer_availability_history','SELECT'),('support_requests','SELECT')))<>14
  then raise exception 'Unexpected rehearsal policy set'; end if;

  -- Both historical pairs for profiles are identical.
  alter policy profiles_select_own on cp_rehearsal.profiles using (id=(select auth.uid()));
  alter policy profiles_update_own on cp_rehearsal.profiles
    using (id=(select auth.uid())) with check (id=(select auth.uid()));
  drop policy "Lire son propre profil" on cp_rehearsal.profiles;
  drop policy "Modifier son propre profil" on cp_rehearsal.profiles;

  alter policy "OF peut créer un organisme" on cp_rehearsal.organismes
    with check (owner_id=(select auth.uid()));
  alter policy "OF peut lire ses organismes" on cp_rehearsal.organismes
    using (owner_id=(select auth.uid()));
  alter policy "OF peut modifier ses organismes" on cp_rehearsal.organismes
    using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));

  alter policy "OF peut lire ses liens formateurs" on cp_rehearsal.organisme_formateurs
    using (exists(select 1 from cp_rehearsal.organismes o
                  where o.id=organisme_formateurs.organisme_id and o.owner_id=(select auth.uid())));
  alter policy "OF peut rattacher un formateur" on cp_rehearsal.organisme_formateurs
    with check (exists(select 1 from cp_rehearsal.organismes o
                       where o.id=organisme_formateurs.organisme_id and o.owner_id=(select auth.uid())));
  alter policy "OF peut modifier ses infos privées formateur" on cp_rehearsal.organisme_formateurs
    using (exists(select 1 from cp_rehearsal.organismes o
                  where o.id=organisme_formateurs.organisme_id and o.owner_id=(select auth.uid())))
    with check (exists(select 1 from cp_rehearsal.organismes o
                       where o.id=organisme_formateurs.organisme_id and o.owner_id=(select auth.uid())));

  alter policy "OF peut créer un formateur" on cp_rehearsal.formateurs
    with check (exists(select 1 from cp_rehearsal.organismes o
                       where o.id=formateurs.created_by_organisme_id and o.owner_id=(select auth.uid())));
  create policy formateurs_select_accessible on cp_rehearsal.formateurs for select to authenticated
    using (profile_id=(select auth.uid()) or visibility='public'
      or exists(select 1 from cp_rehearsal.organismes o
                where o.id=formateurs.created_by_organisme_id and o.owner_id=(select auth.uid()))
      or exists(select 1 from cp_rehearsal.organisme_formateurs ofl
                join cp_rehearsal.organismes o on o.id=ofl.organisme_id
                where ofl.formateur_id=formateurs.id and o.owner_id=(select auth.uid())));
  drop policy "Formateur peut lire sa fiche" on cp_rehearsal.formateurs;
  drop policy "OF peut lire formateurs accessibles" on cp_rehearsal.formateurs;
  -- Permissive policies combine independently for the old and new row.
  create policy formateurs_update_accessible on cp_rehearsal.formateurs for update to authenticated
    using (profile_id=(select auth.uid()) or
           (visibility='private' and exists(select 1 from cp_rehearsal.organismes o
              where o.id=formateurs.created_by_organisme_id and o.owner_id=(select auth.uid()))))
    with check (profile_id=(select auth.uid()) or
           (visibility='private' and exists(select 1 from cp_rehearsal.organismes o
              where o.id=formateurs.created_by_organisme_id and o.owner_id=(select auth.uid()))));
  drop policy "Formateur peut modifier sa fiche" on cp_rehearsal.formateurs;
  drop policy "OF peut modifier ses formateurs privés" on cp_rehearsal.formateurs;

  alter policy organization_members_select on cp_rehearsal.organization_members
    using (user_id=(select auth.uid()) or cp_rehearsal.has_organization_role(
      organization_id, array['owner','admin','manager']::cp_rehearsal.organization_role[]));
  alter policy "Users can read allowed trainers" on cp_rehearsal.trainers
    using (user_id=(select auth.uid()) or exists(select 1 from cp_rehearsal.organization_trainers ot
              where ot.trainer_id=trainers.id and cp_rehearsal.is_organization_member(ot.organization_id)));

  create policy mission_trainer_history_select on cp_rehearsal.mission_trainer_history
    for select to authenticated using (
      exists(select 1 from cp_rehearsal.missions m
             join cp_rehearsal.organization_members om on om.organization_id=m.organization_id
             where m.id=mission_trainer_history.mission_id and om.user_id=(select auth.uid()) and om.status='active')
      or exists(select 1 from cp_rehearsal.trainers t
                where t.id=mission_trainer_history.trainer_id and t.user_id=(select auth.uid())));
  drop policy mission_trainer_history_select_organization on cp_rehearsal.mission_trainer_history;
  drop policy mission_trainer_history_select_trainer on cp_rehearsal.mission_trainer_history;

  create policy trainer_availability_history_select on cp_rehearsal.trainer_availability_history
    for select to authenticated using (
      exists(select 1 from cp_rehearsal.organization_trainers ot
             join cp_rehearsal.organization_members om on om.organization_id=ot.organization_id
             where ot.trainer_id=trainer_availability_history.trainer_id
               and om.user_id=(select auth.uid()) and om.status='active')
      or exists(select 1 from cp_rehearsal.trainers t
                where t.id=trainer_availability_history.trainer_id and t.user_id=(select auth.uid())));
  drop policy "Organization members can read availability history" on cp_rehearsal.trainer_availability_history;
  drop policy "Trainer can read own availability history" on cp_rehearsal.trainer_availability_history;

  create policy support_requests_select on cp_rehearsal.support_requests for select to authenticated
    using ((requester_user_id is not null and requester_user_id=(select auth.uid()))
            or (select cp_rehearsal.is_platform_admin()));
  drop policy support_requests_platform_admin_select on cp_rehearsal.support_requests;
  drop policy support_requests_select_own on cp_rehearsal.support_requests;
end $qa_policies$;
