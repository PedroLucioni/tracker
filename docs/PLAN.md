# Plan: agente ChatGPT + planes de entrenamiento y comidas

Fecha: 2026-12-05. Branch de integración: `t3/audit-ai-tracker-plans`.

## Auditoría (estado actual)

- Stack: Vite 8 + React 19 + TypeScript, Supabase (`goals`, `goal_logs`), PWA (vite-plugin-pwa), hash router propio.
- `npm run build`, `tsc -b` y `vitest` (20 tests) pasan.
- En dev y en `vite preview` locales todas las vistas cargan (inicio, historial, métricas, nuevo objetivo, detalle). El error de carga no se reproduce en este equipo, así que las causas probables son externas:
  - `src/supabaseClient.ts` hace `throw` al importarse si faltan las env vars → pantalla en blanco sin mensaje (pasa en un deploy sin `VITE_SUPABASE_*`).
  - No hay ErrorBoundary: cualquier excepción de render deja la vista vacía.
  - El service worker (`registerType: 'autoUpdate'`) puede servir un bundle viejo de la versión vanilla a un celular que ya tenía la PWA instalada. El `dist/` del checkout principal es del 25/10 (pre-React).
  - El README menciona `.env.local.example` pero el archivo no existe.
- Seguridad: RLS desactivado y `user_id` nulo (`supabase/disable_auth_temporal.sql`). Cualquiera con la URL + anon key lee y escribe todo. No hay login.
- Íconos: placeholders sólidos (`scripts/generate-icons.cjs`), sin `apple-touch-icon` ni ícono maskable.
- Bundle de 817 kB sin code-splitting.

## Decisiones de arquitectura

- **ChatGPT con la suscripción, no la API.** No existe una forma oficial de meter la suscripción de ChatGPT dentro de la app. Lo que sí se puede: que ChatGPT (web y app del celular) se conecte a los datos del Tracker. Se construye **un único backend** (Supabase Edge Function `tracker-agent`) que expone las mismas herramientas de dos maneras:
  1. **REST + OpenAPI** → para un **GPT personalizado con Actions** (funciona en la app del celular, con voz y fotos).
  2. **Servidor MCP (streamable HTTP)** → para una **app/conector en modo desarrollador** de ChatGPT, que además puede usarse desde **Tareas programadas** de ChatGPT (las tareas no soportan GPTs).
  Autenticación: token personal (Bearer) generado desde la app, guardado hasheado en `agent_tokens`.
- **Revisión semanal**: dos capas.
  1. `pg_cron` en Supabase (domingo 23:00 ART) calcula el cumplimiento de la semana y guarda una fila en `weekly_reviews` con un resumen determinístico, y si no hay plan para la semana siguiente lo clona aplicando reglas simples (progresión / descarga).
  2. Una **tarea programada de ChatGPT** (lunes 8:00) lee esa revisión con el conector, ajusta los planes con criterio y escribe el plan nuevo.
- **Login**: Supabase Auth email + contraseña, un solo usuario, RLS reactivado. Las filas existentes se asignan al usuario con un script de migración.

## Contrato de datos (todas las tareas lo respetan)

Archivo dueño: `supabase/migrations/0002_auth_and_plans.sql` (tarea A). Todas las tablas nuevas: `id uuid pk default gen_random_uuid()`, `user_id uuid not null default auth.uid() references auth.users(id) on delete cascade`, `created_at timestamptz not null default now()`, RLS "own rows" en las 4 operaciones.

| Tabla | Columnas propias |
|---|---|
| `training_plans` | `week_start date not null` (lunes), `status text check in ('active','archived') default 'active'`, `title text not null`, `notes text`, `created_by text check in ('user','agent','auto') default 'user'`. Único parcial: un `active` por `(user_id, week_start)`. |
| `training_plan_items` | `plan_id uuid fk training_plans on delete cascade`, `day_of_week int check 1..7` (1 = lunes), `exercise text not null`, `sets int`, `reps text` (ej. `"8-10"`), `target_weight_kg numeric`, `notes text`, `sort int default 0` |
| `workout_sessions` | `performed_on date not null`, `plan_id uuid null fk training_plans on delete set null`, `day_of_week int null`, `notes text`, `source text check in ('app','agent') default 'app'` |
| `workout_sets` | `session_id uuid fk workout_sessions on delete cascade`, `exercise text not null`, `set_number int not null`, `reps int`, `weight_kg numeric`, `rpe numeric`, `notes text` |
| `meal_plans` | `week_start date not null`, `status`, `title`, `notes`, `created_by` (igual que training_plans), `target_kcal int`, `target_protein_g int`, `target_carbs_g int`, `target_fat_g int` |
| `meal_plan_items` | `plan_id uuid fk meal_plans on delete cascade`, `day_of_week int null` (null = todos los días), `meal_slot text check in ('desayuno','almuerzo','merienda','cena','snack')`, `description text not null`, `kcal int`, `protein_g numeric`, `carbs_g numeric`, `fat_g numeric`, `sort int default 0` |
| `meal_logs` | `eaten_at timestamptz not null default now()`, `meal_slot text` (mismo check, nullable), `description text not null`, `kcal int`, `protein_g numeric`, `carbs_g numeric`, `fat_g numeric`, `photo_path text` (ruta en bucket `meal-photos`), `source text check in ('app','agent') default 'app'`, `notes text` |
| `weekly_reviews` | `week_start date not null`, `kind text check in ('training','meals')`, `adherence numeric` (0..1), `summary jsonb not null default '{}'`, `agent_notes text`, `next_plan_id uuid null`, `reviewed_by text check in ('auto','agent') default 'auto'`. Único `(user_id, week_start, kind, reviewed_by)`. |
| `agent_tokens` | `name text not null`, `token_hash text not null unique` (sha256 hex), `last_used_at timestamptz`, `revoked_at timestamptz`. RLS: select/insert/update own; nunca se guarda el token plano. |

Storage: bucket privado `meal-photos`, path `{user_id}/{uuid}.jpg`, policies own-folder.

Tipos TS: `src/lib/types.ts` agrega interfaces con los mismos nombres en PascalCase singular (`TrainingPlan`, `TrainingPlanItem`, `WorkoutSession`, `WorkoutSet`, `MealPlan`, `MealPlanItem`, `MealLog`, `WeeklyReview`, `AgentToken`) y `MealSlot`.

Semana: lunes a domingo, zona `America/Argentina/Buenos_Aires`; `week_start` = fecha del lunes. Reusar `src/lib/periods.ts`.

## Tareas

| # | Tarea | Agente / modelo | Depende de | Archivos dueños |
|---|---|---|---|---|
| A | Login email+contraseña, sesión, RLS de vuelta, migración con el contrato de datos, script para asignar filas existentes, pantalla de tokens del agente | Claude Opus 5.5 (high) | — | `supabase/migrations/**`, `src/auth/**`, `src/screens/LoginScreen.tsx`, `src/screens/SettingsScreen.tsx`, `src/supabaseClient.ts`, `src/lib/types.ts`, `src/lib/agentTokens.ts` |
| B | Error de carga: ErrorBoundary, mensaje claro si faltan env vars, aviso de actualización del service worker, `.env.local.example`, code-splitting | Codex GPT-6.2 Sol (medium) | — | `src/main.tsx`, `src/components/ErrorBoundary.tsx`, `src/components/UpdatePrompt.tsx`, `.env.local.example`, `vite.config.ts` (solo `build`/PWA `registerType`) |
| C | Ícono propio de la app (iPhone/Android/favicon) | Antigravity Gemini 4 Neon | — | `public/icons/**`, `public/favicon.svg`, `public/apple-touch-icon.png`, `index.html` (solo `<link>`/meta), `vite.config.ts` (solo `manifest.icons`), `scripts/generate-icons.*` |
| D | Secciones Entrenamiento y Comidas en la app (plan semanal, registro de sesiones/series, registro de comidas con foto, cumplimiento) | Antigravity Gemini 4 Neon | contrato | `src/lib/training.ts`, `src/lib/meals.ts`, `src/screens/Training*.tsx`, `src/screens/Meal*.tsx`, `src/app/router.ts`, `src/components/AppShell.tsx` (nav), `src/App.tsx` (rutas) |
| E | Backend del agente: Edge Function REST+OpenAPI+MCP, revisión semanal con pg_cron, instrucciones del GPT y guía de setup | Codex GPT-6.2 Sol (high) | contrato | `supabase/functions/**`, `supabase/migrations/0003_weekly_review.sql`, `docs/agent/**` |
| R | Revisión cruzada de seguridad y correctitud del conjunto | Claude Opus 5.5 | A–E integradas | — |

## Lo que tiene que hacer Pedro (no lo puede hacer un agente)

1. Correr las migraciones en el SQL Editor de Supabase y crear su usuario.
2. `supabase functions deploy tracker-agent` (requiere `supabase login`).
3. Crear el GPT personalizado / la app en modo desarrollador en ChatGPT y pegar el token.
4. Crear la tarea programada semanal en ChatGPT.
5. Deployar la app con HTTPS (Vercel/Netlify) para instalarla en el celular.
