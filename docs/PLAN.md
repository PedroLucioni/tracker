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

---

# Fase 2 (2026-12-06): Asistente dentro de la app con la suscripción de ChatGPT

## Contexto

- Migraciones 0001–0003 aplicadas en el Supabase real (RLS activo, 9 tablas nuevas, bucket privado, job semanal). Login funcionando.
- OpenAI ofrece **Sign in with ChatGPT con uso del plan** (preview, sept. 2026) para apps open source / locales / VMs propias: OAuth con PKCE, redirect loopback `http://127.0.0.1:1455/...`, client dinámico (`dynamic_agent_client` → `oaiapp_...`), scopes `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct`, resource `https://api.openai.com/v1`. Inferencia por `POST https://api.openai.com/v1/responses` con `store:false`, `stream:true`, sin `previous_response_id`, sin `temperature`/`max_output_tokens`/etc., con function calling e imágenes. Docs: https://developers.openai.com/siwc/token-sharing-open-source (+ `/sign-in`, `/models-and-inference`, `/preview-limitations`, `/self-hosted-vms`).
- El repo pasa a público (open source, licencia MIT). Todo se deploya en el VPS Hostinger del usuario con **Coolify**: la web (estática) y el servicio del agente. Supabase sigue en supabase.com (DB, Auth, Storage, Edge Function `tracker-agent`).

## Arquitectura

```
App (PWA, Coolify)  ──Bearer <Supabase access token>──►  tracker-assistant (Node, Coolify, VPS)
   │  lee/escribe chat_messages (RLS)                        │  tokens SIWC en volumen persistente
   │  sube fotos a meal-photos                               ├─► api.openai.com/v1/responses (plan de ChatGPT)
   ▼                                                         └─► Edge Function tracker-agent (REST, Bearer trk_...)
Supabase                                                          = herramientas que leen/escriben todo
```

- El servicio del agente es **sin estado de conversación**: la app manda el historial reciente en cada pedido (la preview de OpenAI exige reenviarlo igual).
- Las herramientas NO se reimplementan: el agente llama a la Edge Function `tracker-agent` (REST de la tarea E) con un token `trk_` generado en Ajustes y guardado como secreto del servicio. Así RLS/alcance por usuario y revocación ya existen.
- Revisión semanal con IA: el propio servicio corre un cron (lunes 08:00 America/Argentina/Buenos_Aires) con `docs/agent/WEEKLY_TASK_PROMPT.md` usando las mismas herramientas. Reemplaza a la tarea programada de ChatGPT (que queda como alternativa).

## Contrato HTTP del servicio `tracker-assistant`

Base: `VITE_ASSISTANT_URL` (ej. `https://asistente.<dominio>`). CORS: solo el origen de la app (`ALLOWED_ORIGIN`). Auth en todos los endpoints `/v1/*`: `Authorization: Bearer <access_token de Supabase del usuario logueado>`; el servicio lo valida contra Supabase Auth (JWKS / `auth.getUser`) y exige `sub == OWNER_USER_ID`.

- `GET /health` → `200 {"ok":true}` (sin auth, para Coolify).
- `GET /v1/status` → `{ connected: boolean, account?: { email?: string, plan?: string }, model: string|null, models: string[], quota: { message: string, retry_at?: string } | null, weekly_review: { next_run: string, last_run?: string, last_status?: "ok"|"error" } }`
- `PUT /v1/settings` body `{ model?: string }` → igual que status. Persistido en el volumen.
- `POST /v1/chat` body:
  ```json
  { "messages": [ { "role": "user"|"assistant", "content": "texto",
                    "images": [ { "url": "<signed URL de meal-photos, 10 min>", "photo_path": "<user_id>/<uuid>.jpg" } ] } ],
    "client_time": "2026-12-06T13:05:00-03:00" }
  ```
  Últimos ≤ 30 mensajes; el último es del usuario. Respuesta `text/event-stream`, eventos:
  - `event: delta` `data: {"text":"..."}`
  - `event: tool` `data: {"id":"...","name":"log_meal","status":"start"|"done"|"error","summary":"Registré: milanesa con ensalada (780 kcal)"}`
  - `event: done` `data: {"message":{"role":"assistant","content":"texto final"},"tools":[{"name":"...","summary":"..."}]}`
  - `event: error` `data: {"code":"not_connected"|"plan_quota"|"unauthorized"|"upstream"|"bad_request","message":"texto en español","retry_at"?: "ISO 8601, solo plan_quota"}`
- `POST /v1/review/run` → dispara la revisión semanal ahora (misma salida que `done`/`error` en JSON).

Conexión con ChatGPT (una sola vez, en la consola del VPS / terminal de Coolify): `conectar-ia` imprime el link de autorización, el usuario autoriza, pega la URL `http://127.0.0.1:1455/...` a la que fue redirigido, y el servicio guarda tokens cifrados (`TOKEN_ENCRYPTION_KEY`) en `/data`. `desconectar-ia` los borra. Si existe un método oficial mejor para VMs propias (ver `/self-hosted-vms`), se usa ese.

## Tabla nueva: `chat_messages` (migración `0004_assistant.sql`)

`id uuid pk default gen_random_uuid()`, `user_id uuid not null default auth.uid() references auth.users(id) on delete cascade`, `role text not null check (role in ('user','assistant'))`, `content text not null default ''`, `images jsonb not null default '[]'` (array de `{photo_path}`), `tools jsonb not null default '[]'` (array de `{name, summary}`), `created_at timestamptz not null default now()`. RLS own rows (select/insert/delete; sin update). Índice `(user_id, created_at desc)`. La escribe y lee la **app**; el servicio no la toca.

## Cambio en la Edge Function `tracker-agent`

`log_meal` acepta además `photo_path` (string) para una foto ya subida por la app: validar que empiece con `<userId>/`, termine en `.jpg`, y exista en el bucket; no borrarla si falla el insert (la dueña es la app).

## Tareas fase 2

| # | Tarea | Modelo | Archivos dueños |
|---|---|---|---|
| F | Servicio `tracker-assistant` (SIWC, loop de Responses + function calling vía Edge Function, cron semanal, `conectar-ia`, Dockerfile) + cambio `photo_path` en la Edge Function | Codex GPT-6.2 Sol (high) | `assistant/**`, `supabase/functions/tracker-agent/**`, `docs/agent/ASSISTANT.md` |
| G | Pantalla Asistente en la app (chat, fotos, streaming, historial en `chat_messages`, estado/ajustes del asistente) + migración 0004 | Claude Sonnet 5.5 (high) | `supabase/migrations/0004_assistant.sql`, `src/lib/assistant*.ts`, `src/screens/Assistant*.tsx`, `src/components/Assistant*.tsx`, cambios acotados en router/App/AppShell/SettingsScreen/types |
| H | Deploy con Coolify: Dockerfile de la web (estática + headers), guía completa de Coolify para web + asistente, variables, dominios/HTTPS, Supabase (Site URL, redirect, Edge Function deploy) | Codex GPT-6.2 Sol (medium) | `Dockerfile`, `.dockerignore`, `deploy/**`, `docs/DEPLOY.md`, README (sección deploy) |
