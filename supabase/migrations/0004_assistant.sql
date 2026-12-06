-- 0004_assistant.sql — historial del chat del Asistente dentro de la app (docs/PLAN.md, Fase 2).
--
-- Qué hace:
--   Crea `chat_messages`, donde la APP (no el servicio tracker-assistant) guarda
--   y lee la conversación. RLS "own rows": select / insert / delete; no hay update.
--
-- Requiere 0002_auth_and_plans.sql. Si ya corriste 0003, también crea la policy
-- restrictiva que deja afuera a los clientes OAuth (ChatGPT) de esta tabla.
--
-- Es idempotente: se puede volver a correr sin romper nada.
-- Ejecutar completo en el SQL Editor de Supabase (corre como `postgres`).

begin;

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null default '',
  images jsonb not null default '[]'::jsonb, -- [{ "photo_path": "{user_id}/{uuid}.jpg" }]
  tools jsonb not null default '[]'::jsonb,  -- [{ "name": "log_meal", "summary": "Registré: ..." }]
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_user_created_idx
  on public.chat_messages (user_id, created_at desc);

alter table public.chat_messages enable row level security;

drop policy if exists "chat_messages: select own" on public.chat_messages;
create policy "chat_messages: select own" on public.chat_messages
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "chat_messages: insert own" on public.chat_messages;
create policy "chat_messages: insert own" on public.chat_messages
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "chat_messages: delete own" on public.chat_messages;
create policy "chat_messages: delete own" on public.chat_messages
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Igual que el resto de las tablas (0003): solo sesiones de la app, no tokens OAuth de conectores.
drop policy if exists tracker_app_session_only on public.chat_messages;
create policy tracker_app_session_only on public.chat_messages
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

commit;
