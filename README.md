# Tracker

App personal para trackear objetivos diarios, semanales y mensuales, con
gráficos de progreso. PWA instalable desde el iPhone.

## Setup

1. Creá un proyecto en [supabase.com](https://supabase.com) (o usá uno
   existente).
2. **Creá tu usuario (no hay registro público):**
   - Authentication → Users → **Add user** → *Create new user*: email +
     contraseña, y marcá **Auto Confirm User**.
   - Authentication → Sign In / Providers → Email: dejá Email habilitado y
     **desactivá "Allow new users to sign up"**, así nadie más puede crearse
     una cuenta con la anon key.
3. En el SQL Editor de Supabase corré, en orden, las migraciones de
   `supabase/migrations/`:
   - `0001_initial.sql` — tablas `goals` y `goal_logs` (idempotente; si ya
     las tenías no las toca, pero **reactiva RLS**: hasta correr `0002` las
     filas sin dueño dejan de verse, así que corré las dos seguidas).
   - `0002_auth_and_plans.sql` — asigna las filas existentes sin dueño a tu
     usuario, vuelve a poner `user_id not null`, reactiva RLS y crea las
     tablas de planes de entrenamiento/comidas, revisiones semanales, tokens
     del agente y el bucket privado `meal-photos`.
     Si hay más de un usuario en `auth.users`, editá `v_owner_email` al
     principio del script con tu email; si no hay ninguno, falla con un
     mensaje: creá el usuario (paso 2) y volvé a correrlo.
   - `0003_weekly_review.sql` — funciones del agente de ChatGPT, bloqueo de
     tokens OAuth en el acceso directo y revisión semanal automática con
     `pg_cron` (domingo 23:00 de Buenos Aires). Ver `docs/agent/SETUP.md`.
   - Las siguientes (`0004_…`) en orden, cuando existan.

   `supabase/disable_auth_temporal.sql` es **obsoleto**: no lo vuelvas a
   correr.
4. Copiá `.env.local.example` a `.env.local` y completá `VITE_SUPABASE_URL`
   y `VITE_SUPABASE_ANON_KEY` (Project Settings → API).
5. `npm install`
6. `npm run dev` — abre en `http://localhost:5173`. Para probar desde el
   celular en la misma red WiFi, usá la URL de red que muestra la
   consola (`http://<ip-local>:5173`).

## Login y ajustes

- La app pide email y contraseña (Supabase Auth). La sesión se guarda en el
  dispositivo y se renueva sola, así que en la PWA del celular queda
  iniciada hasta que cierres sesión.
- **Ajustes** (`#/settings`): cerrar sesión (solo en ese dispositivo) y
  gestionar los **tokens del agente** de ChatGPT. Al generar uno se muestra
  una sola vez (`trk_…`): copialo y pegalo en el GPT/conector. En la base
  solo se guarda su hash SHA-256; si lo perdés, revocalo y generá otro.
- ¿Te olvidaste la contraseña? Authentication → Users → tu usuario →
  *Send password recovery* o cambiala desde ahí.

## Notas

- El ícono de Tracker se edita en `public/icons/icon.svg`. Con las
  dependencias instaladas, `npm run icons` usa Sharp para regenerar el
  favicon y los PNG para iPhone y Android, incluida la variante maskable.

## Deploy

Publicá la web y el asistente con HTTPS en tu VPS con Coolify v4. La base de
datos, Auth, Storage y la Edge Function quedan en Supabase. Seguí la
[guía de despliegue e instalación en iPhone](docs/DEPLOY.md).
