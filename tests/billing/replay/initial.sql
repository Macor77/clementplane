-- Test-only, minimal prehistory reconstructed from schema metadata and the
-- first migrations. No application records or hosted environment settings.
begin;
do $guard$
begin
  if current_setting('clementplane.replay', true) is distinct from 'local'
     or inet_server_addr() is distinct from '127.0.0.1'::inet
     or inet_client_addr() is distinct from '127.0.0.1'::inet
     or not exists (select from pg_roles where rolname='fixture_owner' and rolsuper)
     or exists (select from pg_extension where extname in ('pg_net','http','pg_cron'))
     or current_user <> 'postgres'
     or exists (select from auth.users)
     or exists (select from pg_class where relnamespace = 'public'::regnamespace
                and relkind in ('r','p','m','v','S','f')) then
    raise exception 'An empty local replay cluster is required';
  end if;
end $guard$;

create type public.user_role as enum ('admin_of', 'formateur');
create type public.formateur_visibility as enum ('private', 'public');
create type public.formateur_claim_status as enum ('unclaimed', 'claimed');
create type public.statut_interne_formateur as enum ('prospect', 'standard', 'premium', 'inactif', 'ne_plus_solliciter');

create table public.trainers (
  id uuid not null default gen_random_uuid(),
  prenom text,
  nom text,
  ville text,
  code_postal text,
  competences text[] default '{}',
  materiel text[] default '{}',
  statut text default 'Inactif',
  created_at timestamptz default now(),
  tarif numeric,
  notes text,
  telephone text,
  email text,
  adresse text,
  latitude numeric,
  longitude numeric,
  constraint trainers_pkey primary key (id)
);
alter table public.trainers enable row level security;
revoke all on public.trainers from public, anon, authenticated;

create table public.trainer_availability (
  id uuid not null default gen_random_uuid(),
  trainer_id uuid not null,
  day date not null,
  status text not null default '',
  updated_at timestamptz not null default now(),
  note text,
  constraint trainer_availability_pkey primary key (id),
  constraint trainer_availability_status_check check ((status = any (array[''::text, 'dispo'::text, 'indispo'::text, 'mission'::text]))),
  constraint trainer_availability_trainer_id_fkey foreign key (trainer_id) references public.trainers(id) on delete cascade
);
alter table public.trainer_availability enable row level security;
revoke all on public.trainer_availability from public, anon, authenticated;

create table public.profiles (
  id uuid not null,
  role public.user_role not null default 'formateur',
  first_name text,
  last_name text,
  email text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_id_fkey foreign key (id) references auth.users(id) on delete cascade,
  constraint profiles_pkey primary key (id)
);
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;

create table public.organismes (
  id uuid not null default gen_random_uuid(),
  name text not null,
  owner_id uuid not null,
  created_at timestamptz not null default now(),
  constraint organismes_owner_id_fkey foreign key (owner_id) references public.profiles(id) on delete cascade,
  constraint organismes_pkey primary key (id)
);
alter table public.organismes enable row level security;
revoke all on public.organismes from public, anon, authenticated;

create table public.formateurs (
  id uuid not null default gen_random_uuid(),
  profile_id uuid,
  created_by_organisme_id uuid,
  visibility public.formateur_visibility not null default 'private',
  claim_status public.formateur_claim_status not null default 'unclaimed',
  first_name text not null,
  last_name text not null,
  email text,
  phone text,
  adresse text,
  ville text,
  code_postal text,
  latitude float8,
  longitude float8,
  tarif_jour numeric(10,2),
  presentation text,
  rayon_intervention_km int4,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint formateurs_created_by_organisme_id_fkey foreign key (created_by_organisme_id) references public.organismes(id) on delete set null,
  constraint formateurs_pkey primary key (id),
  constraint formateurs_profile_id_fkey foreign key (profile_id) references public.profiles(id) on delete set null,
  constraint formateurs_profile_id_key unique (profile_id)
);
alter table public.formateurs enable row level security;
revoke all on public.formateurs from public, anon, authenticated;

create table public.organisme_formateurs (
  organisme_id uuid not null,
  formateur_id uuid not null,
  is_reference bool not null default false,
  statut_interne public.statut_interne_formateur not null default 'prospect',
  note_privee_of text,
  tarif_negocie numeric(10,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organisme_formateurs_formateur_id_fkey foreign key (formateur_id) references public.formateurs(id) on delete cascade,
  constraint organisme_formateurs_organisme_id_fkey foreign key (organisme_id) references public.organismes(id) on delete cascade,
  constraint organisme_formateurs_pkey primary key (organisme_id, formateur_id)
);
alter table public.organisme_formateurs enable row level security;
revoke all on public.organisme_formateurs from public, anon, authenticated;

create table public.missions (
  id uuid not null default gen_random_uuid(),
  client text not null,
  intitule text not null,
  lieu text not null,
  adresse text,
  code_postal text,
  ville text,
  latitude float8,
  longitude float8,
  commentaire text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  constraint missions_pkey primary key (id)
);
alter table public.missions enable row level security;
revoke all on public.missions from public, anon, authenticated;

create table public.mission_dates (
  id uuid not null default gen_random_uuid(),
  mission_id uuid not null,
  date date not null,
  heure_debut time default '09:00:00',
  heure_fin time default '17:00:00',
  created_at timestamptz default now(),
  constraint mission_dates_mission_id_fkey foreign key (mission_id) references public.missions(id) on delete cascade,
  constraint mission_dates_pkey primary key (id)
);
alter table public.mission_dates enable row level security;
revoke all on public.mission_dates from public, anon, authenticated;

create table public.mission_formateurs (
  id uuid not null default gen_random_uuid(),
  mission_id uuid not null,
  formateur_id uuid not null,
  statut text not null default 'selectionne',
  created_at timestamptz default now(),
  constraint mission_formateurs_mission_id_fkey foreign key (mission_id) references public.missions(id) on delete cascade,
  constraint mission_formateurs_pkey primary key (id)
);
alter table public.mission_formateurs enable row level security;
revoke all on public.mission_formateurs from public, anon, authenticated;

grant select, insert, update, delete on public.trainers, public.trainer_availability,
  public.profiles, public.missions, public.mission_dates, public.mission_formateurs
  to authenticated;

-- Legacy policies predate the first versioned files. The obsolete tables
-- have no direct DML grants. Later migrations also revoke availability access.
create policy "Formateur peut lire sa fiche" on public.formateurs for select to authenticated
  using (profile_id=auth.uid());
create policy "Formateur peut modifier sa fiche" on public.formateurs for update to authenticated
  using (profile_id=auth.uid()) with check (profile_id=auth.uid());
create policy "OF peut créer un formateur" on public.formateurs for insert to authenticated
  with check (exists (select 1 from public.organismes o where o.id=formateurs.created_by_organisme_id and o.owner_id=auth.uid()));
create policy "OF peut lire formateurs accessibles" on public.formateurs for select to authenticated
  using (visibility='public'
    or exists (select 1 from public.organismes o where o.id=formateurs.created_by_organisme_id and o.owner_id=auth.uid())
    or exists (select 1 from public.organisme_formateurs ofl join public.organismes o on o.id=ofl.organisme_id
               where ofl.formateur_id=formateurs.id and o.owner_id=auth.uid()));
create policy "OF peut modifier ses formateurs privés" on public.formateurs for update to authenticated
  using (visibility='private' and exists (select 1 from public.organismes o
        where o.id=formateurs.created_by_organisme_id and o.owner_id=auth.uid()))
  with check (visibility='private' and exists (select 1 from public.organismes o
        where o.id=formateurs.created_by_organisme_id and o.owner_id=auth.uid()));
create policy "OF peut lire ses liens formateurs" on public.organisme_formateurs for select to authenticated
  using (exists (select 1 from public.organismes o where o.id=organisme_formateurs.organisme_id and o.owner_id=auth.uid()));
create policy "OF peut modifier ses infos privées formateur" on public.organisme_formateurs for update to authenticated
  using (exists (select 1 from public.organismes o where o.id=organisme_formateurs.organisme_id and o.owner_id=auth.uid()))
  with check (exists (select 1 from public.organismes o where o.id=organisme_formateurs.organisme_id and o.owner_id=auth.uid()));
create policy "OF peut rattacher un formateur" on public.organisme_formateurs for insert to authenticated
  with check (exists (select 1 from public.organismes o where o.id=organisme_formateurs.organisme_id and o.owner_id=auth.uid()));
create policy "OF peut créer un organisme" on public.organismes for insert to authenticated
  with check (owner_id=auth.uid());
create policy "OF peut lire ses organismes" on public.organismes for select to authenticated
  using (owner_id=auth.uid());
create policy "OF peut modifier ses organismes" on public.organismes for update to authenticated
  using (owner_id=auth.uid()) with check (owner_id=auth.uid());
create policy "Lire son propre profil" on public.profiles for select to authenticated
  using (id=auth.uid());
create policy "Modifier son propre profil" on public.profiles for update to authenticated
  using (id=auth.uid()) with check (id=auth.uid());
create policy "Public Read (availability)" on public.trainer_availability for select to public using (true);

commit;
