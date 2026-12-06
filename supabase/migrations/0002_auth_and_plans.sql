-- 0002_auth_and_plans.sql — login de vuelta + contrato de datos (docs/PLAN.md).
--
-- Qué hace:
--   1. Asigna las filas de goals/goal_logs con user_id nulo (quedaron así por
--      supabase/disable_auth_temporal.sql) a TU usuario de Supabase Auth.
--   2. Vuelve a poner user_id not null default auth.uid() y reactiva RLS.
--   3. Crea las tablas de planes de entrenamiento/comidas, revisiones
--      semanales y tokens del agente, todas con RLS "own rows".
--   4. Crea el bucket privado `meal-photos` con policies por carpeta {user_id}/.
--
-- ANTES de correrlo: creá tu usuario en Authentication → Users → "Add user"
-- (email + contraseña, marcá "Auto Confirm User"). Ver README.
--
-- Es idempotente: se puede volver a correr sin romper nada.
-- Ejecutar completo en el SQL Editor de Supabase (corre como `postgres`).

begin;

-- ---------------------------------------------------------------------------
-- 1. Asignar filas existentes sin dueño
-- ---------------------------------------------------------------------------
-- Por defecto toma el ÚNICO usuario de auth.users. Si tenés más de uno,
-- reemplazá null por tu email en v_owner_email (ej. 'yo@ejemplo.com').
-- Si no hay filas sin dueño, este bloque no hace nada.
do $$
declare
  v_owner_email text := null;  -- <- reemplazar si hay más de un usuario
  v_user_count int;
  v_owner uuid;
begin
  if not exists (select 1 from public.goals where user_id is null)
     and not exists (select 1 from public.goal_logs where user_id is null) then
    return;
  end if;

  if v_owner_email is not null then
    select id into v_owner from auth.users where lower(email) = lower(v_owner_email);
    if v_owner is null then
      raise exception 'No existe un usuario con email %. Crealo en Authentication → Users o corregí v_owner_email.', v_owner_email;
    end if;
  else
    select count(*) into v_user_count from auth.users;
    if v_user_count = 0 then
      raise exception 'Hay filas sin dueño en goals/goal_logs pero no existe ningún usuario en auth.users. Creá tu usuario (Authentication → Users → Add user) y volvé a correr esta migración.';
    elsif v_user_count > 1 then
      raise exception 'Hay % usuarios en auth.users y no sé a cuál asignar las filas existentes. Editá v_owner_email en este bloque con tu email y volvé a correr.', v_user_count;
    end if;
    select id into v_owner from auth.users limit 1;
  end if;

  update public.goals set user_id = v_owner where user_id is null;
  -- Cada log hereda el dueño de su objetivo.
  update public.goal_logs l set user_id = g.user_id
    from public.goals g
   where l.goal_id = g.id and l.user_id is null;
  update public.goal_logs set user_id = v_owner where user_id is null;

  raise notice 'Filas existentes asignadas al usuario %', v_owner;
end $$;

-- ---------------------------------------------------------------------------
-- 2. goals / goal_logs: user_id obligatorio + RLS
-- ---------------------------------------------------------------------------
alter table public.goals alter column user_id set default auth.uid();
alter table public.goals alter column user_id set not null;
alter table public.goal_logs alter column user_id set default auth.uid();
alter table public.goal_logs alter column user_id set not null;

alter table public.goals enable row level security;
alter table public.goal_logs enable row level security;

create index if not exists goals_user_id_idx on public.goals (user_id);
create index if not exists goal_logs_user_id_idx on public.goal_logs (user_id);

-- ---------------------------------------------------------------------------
-- 3. Tablas del contrato
-- ---------------------------------------------------------------------------
create table if not exists public.training_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  week_start date not null check (extract(isodow from week_start) = 1),
  status text not null default 'active' check (status in ('active', 'archived')),
  title text not null,
  notes text,
  created_by text not null default 'user' check (created_by in ('user', 'agent', 'auto'))
);
create unique index if not exists training_plans_one_active_per_week
  on public.training_plans (user_id, week_start) where status = 'active';
create index if not exists training_plans_user_week_idx
  on public.training_plans (user_id, week_start);

create table if not exists public.training_plan_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  plan_id uuid not null references public.training_plans(id) on delete cascade,
  day_of_week int not null check (day_of_week between 1 and 7),
  exercise text not null,
  sets int,
  reps text,
  target_weight_kg numeric,
  notes text,
  sort int not null default 0
);
create index if not exists training_plan_items_plan_idx
  on public.training_plan_items (plan_id, day_of_week, sort);
create index if not exists training_plan_items_user_idx
  on public.training_plan_items (user_id);

create table if not exists public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  performed_on date not null,
  plan_id uuid references public.training_plans(id) on delete set null,
  day_of_week int check (day_of_week between 1 and 7),
  notes text,
  source text not null default 'app' check (source in ('app', 'agent'))
);
create index if not exists workout_sessions_user_performed_idx
  on public.workout_sessions (user_id, performed_on);
create index if not exists workout_sessions_plan_idx
  on public.workout_sessions (plan_id);

create table if not exists public.workout_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  session_id uuid not null references public.workout_sessions(id) on delete cascade,
  exercise text not null,
  set_number int not null,
  reps int,
  weight_kg numeric,
  rpe numeric,
  notes text
);
create index if not exists workout_sets_session_idx
  on public.workout_sets (session_id, set_number);
create index if not exists workout_sets_user_idx
  on public.workout_sets (user_id);

create table if not exists public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  week_start date not null check (extract(isodow from week_start) = 1),
  status text not null default 'active' check (status in ('active', 'archived')),
  title text not null,
  notes text,
  created_by text not null default 'user' check (created_by in ('user', 'agent', 'auto')),
  target_kcal int,
  target_protein_g int,
  target_carbs_g int,
  target_fat_g int
);
create unique index if not exists meal_plans_one_active_per_week
  on public.meal_plans (user_id, week_start) where status = 'active';
create index if not exists meal_plans_user_week_idx
  on public.meal_plans (user_id, week_start);

create table if not exists public.meal_plan_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  plan_id uuid not null references public.meal_plans(id) on delete cascade,
  day_of_week int check (day_of_week between 1 and 7), -- null = todos los días
  meal_slot text not null check (meal_slot in ('desayuno', 'almuerzo', 'merienda', 'cena', 'snack')),
  description text not null,
  kcal int,
  protein_g numeric,
  carbs_g numeric,
  fat_g numeric,
  sort int not null default 0
);
create index if not exists meal_plan_items_plan_idx
  on public.meal_plan_items (plan_id, day_of_week, sort);
create index if not exists meal_plan_items_user_idx
  on public.meal_plan_items (user_id);

create table if not exists public.meal_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  eaten_at timestamptz not null default now(),
  meal_slot text check (meal_slot in ('desayuno', 'almuerzo', 'merienda', 'cena', 'snack')),
  description text not null,
  kcal int,
  protein_g numeric,
  carbs_g numeric,
  fat_g numeric,
  photo_path text, -- ruta dentro del bucket meal-photos: {user_id}/{uuid}.jpg
  source text not null default 'app' check (source in ('app', 'agent')),
  notes text
);
create index if not exists meal_logs_user_eaten_idx
  on public.meal_logs (user_id, eaten_at desc);

create table if not exists public.weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  week_start date not null check (extract(isodow from week_start) = 1),
  kind text not null check (kind in ('training', 'meals')),
  adherence numeric check (adherence between 0 and 1),
  summary jsonb not null default '{}'::jsonb,
  agent_notes text,
  next_plan_id uuid, -- training_plans.id o meal_plans.id según kind (sin FK)
  reviewed_by text not null default 'auto' check (reviewed_by in ('auto', 'agent')),
  unique (user_id, week_start, kind, reviewed_by)
);
create index if not exists weekly_reviews_user_week_idx
  on public.weekly_reviews (user_id, week_start desc);

create table if not exists public.agent_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  name text not null check (length(trim(name)) between 1 and 80),
  -- sha256 hex (minúsculas) del token completo, incluido el prefijo "trk_".
  -- El token plano nunca se guarda.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists agent_tokens_user_idx on public.agent_tokens (user_id);

-- ---------------------------------------------------------------------------
-- 4. RLS: "own rows" en todas las tablas
-- ---------------------------------------------------------------------------
-- Se usa (select auth.uid()) para que Postgres lo evalúe una vez por query.
do $$
declare
  t text;
  own_all text[] := array[
    'goals', 'goal_logs',
    'training_plans', 'training_plan_items', 'workout_sessions', 'workout_sets',
    'meal_plans', 'meal_plan_items', 'meal_logs', 'weekly_reviews'
  ];
begin
  foreach t in array own_all loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists %I on public.%I', t || ': select own', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || ': select own', t);

    execute format('drop policy if exists %I on public.%I', t || ': insert own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || ': insert own', t);

    execute format('drop policy if exists %I on public.%I', t || ': update own', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || ': update own', t);

    execute format('drop policy if exists %I on public.%I', t || ': delete own', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || ': delete own', t);
  end loop;
end $$;

-- agent_tokens: select/insert/update propios, sin delete (se revoca con revoked_at).
alter table public.agent_tokens enable row level security;
drop policy if exists "agent_tokens: select own" on public.agent_tokens;
create policy "agent_tokens: select own" on public.agent_tokens
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "agent_tokens: insert own" on public.agent_tokens;
create policy "agent_tokens: insert own" on public.agent_tokens
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "agent_tokens: update own" on public.agent_tokens;
create policy "agent_tokens: update own" on public.agent_tokens
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "agent_tokens: delete own" on public.agent_tokens;

-- Policies RESTRICTIVE: además de ser dueño de la fila, la fila padre
-- (objetivo, plan o sesión) también tiene que ser tuya. Evita colgar filas
-- propias de un padre ajeno.
drop policy if exists "goal_logs: parent own" on public.goal_logs;
create policy "goal_logs: parent own" on public.goal_logs
  as restrictive for all to authenticated
  using (true)
  with check (exists (select 1 from public.goals p where p.id = goal_id and p.user_id = (select auth.uid())));

drop policy if exists "training_plan_items: parent own" on public.training_plan_items;
create policy "training_plan_items: parent own" on public.training_plan_items
  as restrictive for all to authenticated
  using (true)
  with check (exists (select 1 from public.training_plans p where p.id = plan_id and p.user_id = (select auth.uid())));

drop policy if exists "workout_sessions: parent own" on public.workout_sessions;
create policy "workout_sessions: parent own" on public.workout_sessions
  as restrictive for all to authenticated
  using (true)
  with check (plan_id is null or exists (select 1 from public.training_plans p where p.id = plan_id and p.user_id = (select auth.uid())));

drop policy if exists "workout_sets: parent own" on public.workout_sets;
create policy "workout_sets: parent own" on public.workout_sets
  as restrictive for all to authenticated
  using (true)
  with check (exists (select 1 from public.workout_sessions p where p.id = session_id and p.user_id = (select auth.uid())));

drop policy if exists "meal_plan_items: parent own" on public.meal_plan_items;
create policy "meal_plan_items: parent own" on public.meal_plan_items
  as restrictive for all to authenticated
  using (true)
  with check (exists (select 1 from public.meal_plans p where p.id = plan_id and p.user_id = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- 5. Storage: bucket privado meal-photos, path {user_id}/{uuid}.jpg
-- ---------------------------------------------------------------------------
-- Solo JPEG (la app y el agente siempre suben image/jpeg). Si el bucket ya
-- existía, también se le aplican el límite y el tipo permitido.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('meal-photos', 'meal-photos', false, 10485760, array['image/jpeg']) -- 10 MB
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "meal-photos: select own" on storage.objects;
create policy "meal-photos: select own" on storage.objects
  for select to authenticated
  using (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "meal-photos: insert own" on storage.objects;
create policy "meal-photos: insert own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "meal-photos: update own" on storage.objects;
create policy "meal-photos: update own" on storage.objects
  for update to authenticated
  using (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "meal-photos: delete own" on storage.objects;
create policy "meal-photos: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
