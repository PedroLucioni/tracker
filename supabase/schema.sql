-- Ejecutar en el SQL Editor del proyecto Supabase.

create table if not exists goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  title text not null,
  period text not null check (period in ('daily', 'weekly', 'monthly')),
  mode text not null check (mode in ('boolean', 'counter')),
  target_count int not null default 1,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists goal_logs (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references goals(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id),
  period_key text not null,
  count int not null default 1,
  created_at timestamptz not null default now(),
  unique (goal_id, period_key)
);

alter table goals enable row level security;
alter table goal_logs enable row level security;

create policy "goals: select own" on goals
  for select using (auth.uid() = user_id);
create policy "goals: insert own" on goals
  for insert with check (auth.uid() = user_id);
create policy "goals: update own" on goals
  for update using (auth.uid() = user_id);
create policy "goals: delete own" on goals
  for delete using (auth.uid() = user_id);

create policy "goal_logs: select own" on goal_logs
  for select using (auth.uid() = user_id);
create policy "goal_logs: insert own" on goal_logs
  for insert with check (auth.uid() = user_id);
create policy "goal_logs: update own" on goal_logs
  for update using (auth.uid() = user_id);
create policy "goal_logs: delete own" on goal_logs
  for delete using (auth.uid() = user_id);
