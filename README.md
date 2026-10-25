# Tracker

App personal para trackear objetivos diarios, semanales y mensuales, con
gráficos de progreso. PWA instalable desde el iPhone.

## Setup

1. Creá un proyecto en [supabase.com](https://supabase.com) (o usá uno
   existente).
2. En el SQL Editor de Supabase, corré `supabase/schema.sql`.
3. Para conservar el acceso directo actual, corré
   `supabase/disable_auth_temporal.sql`. Esto desactiva RLS y está pensado
   únicamente para esta app personal; no publiques la URL para terceros.
4. Copiá `.env.local.example` a `.env.local` y completá `VITE_SUPABASE_URL`
   y `VITE_SUPABASE_ANON_KEY` (Project Settings → API).
5. `npm install`
6. `npm run dev` — abre en `http://localhost:5173`. Para probar desde el
   celular en la misma red WiFi, usá la URL de red que muestra la
   consola (`http://<ip-local>:5173`).

## Notas

- Los íconos en `public/icons/` son placeholders sólidos generados con
  `scripts/generate-icons.cjs`. Reemplazarlos por íconos reales antes de
  publicar la app.
- Para instalarla de verdad en el iPhone (Safari → Compartir → Agregar a
  inicio) hace falta deployarla con HTTPS (Vercel/Netlify) — pendiente
  como siguiente paso.
