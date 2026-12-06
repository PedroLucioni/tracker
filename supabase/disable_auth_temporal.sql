-- ⚠️ OBSOLETO (2026-12-05): NO volver a correr este script.
-- El login volvió: supabase/migrations/0002_auth_and_plans.sql asigna las
-- filas a tu usuario, vuelve a poner user_id not null y reactiva RLS.
-- Se deja solo como registro histórico de lo que se hizo en la base.
--
-- Sacar el requisito de login temporalmente (2026-09-29).
-- Ejecutar en el SQL Editor del proyecto Supabase "Server Personal".
-- Para revertir más adelante, ver reactivate_auth.sql (a crear cuando
-- se vuelva a armar el login).

alter table goals disable row level security;
alter table goal_logs disable row level security;

alter table goals alter column user_id drop not null;
alter table goals alter column user_id drop default;

alter table goal_logs alter column user_id drop not null;
alter table goal_logs alter column user_id drop default;
