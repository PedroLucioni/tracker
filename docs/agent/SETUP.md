# Conectar Tracker con ChatGPT

Tracker ofrece una API REST para GPT Actions y un servidor MCP para plugins de ChatGPT. Se usan desde ChatGPT con las funciones disponibles en tu suscripción. El backend no requiere una clave de la API de OpenAI.

Al 5 de diciembre de 2026, OpenAI anuncia el retiro general de los GPTs personalizados para el **11 de diciembre de 2026**. La fecha y la posibilidad de crear uno dependen de tu cuenta. Configurá MCP para uso continuo si tu cuenta lo permite. [Calendario y migración de GPTs](https://help.openai.com/en/articles/20001519-custom-gpt-retirement-and-migration-faq)

## 1. Prepará Supabase y publicá la función

1. Integrá las tareas de login y del agente, y prepará tu usuario de Supabase Auth siguiendo el README de Tracker. Aplicá las migraciones `0001`, `0002` y `0003` en ese orden. En un proyecto que ya tiene Tracker, revisá el historial y ejecutá las migraciones pendientes. Si la migración de login indica que necesita asignar filas sin dueño, creá el usuario antes de ejecutarla.
2. Desde la raíz del repo, ejecutá estos comandos con la [CLI de Supabase](https://supabase.com/docs/guides/functions/deploy). Cambiá `<project-ref>` por la referencia del proyecto.

   ```sh
   supabase login
   supabase link --project-ref <project-ref>
   supabase functions deploy tracker-agent --project-ref <project-ref>
   ```

   Supabase inyecta `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en la función. El segundo valor queda en el servidor. La configuración `verify_jwt = false` delega la autenticación al código de la función, que protege todas las herramientas. Solo necesitás `TRACKER_AGENT_PUBLIC_URL` si querés fijar una URL base distinta de la generada a partir de `SUPABASE_URL`. [Variables de entorno de Edge Functions](https://supabase.com/docs/guides/functions/secrets)
3. Abrí `https://<project-ref>.supabase.co/functions/v1/tracker-agent/openapi.json` y verificá que `servers[0].url` sea la ruta pública de la función. Verificá que `/list_goals` devuelva un 401 al abrirlo sin credenciales.
4. En **Supabase → Cron**, verificá que exista `tracker-weekly-auto-review` con `0 2 * * 1` en UTC, equivalente al domingo a las 23:00 en Buenos Aires. Revisá el historial del job tras la primera ejecución. [Supabase Cron](https://supabase.com/docs/guides/cron)

## 2. Configurá un GPT con Actions si tu cuenta aún lo permite

1. En Tracker iniciá sesión, abrí **Ajustes → Tokens del agente**, creá uno llamado «ChatGPT Actions» y copiá el valor `trk_…`. Se muestra una vez. Podés revocarlo o crear otro desde Ajustes.
2. En el editor web de ChatGPT creá o editá tu GPT privado. Pegá el texto de [GPT_INSTRUCTIONS.md](GPT_INSTRUCTIONS.md) en **Instrucciones**.
3. En **Actions → Create new action**, importá la URL de `/openapi.json` de la sección anterior. En **Authentication** elegí **API Key → Bearer** y pegá el valor `trk_…` completo. El editor agrega el prefijo HTTP `Bearer`. Conservá el GPT con acceso **Solo yo** porque usa un token con permisos sobre tu cuenta. [Configurar Actions](https://help.openai.com/en/articles/9442513-configuring-actions-in-gpts)
4. En la vista previa pedí «Mostrame mis objetivos de esta semana» y probá el registro de una comida de ejemplo. Para adjuntar la foto desde Actions, usá un JPEG de hasta 10 MB. El enlace temporario que entrega ChatGPT dura cinco minutos y la imagen se guarda en el bucket privado `meal-photos`. [Archivos de entrada de Actions](https://developers.openai.com/api/docs/actions/sending-files)
5. En el celular usá el chat de texto, adjuntá una foto o dictá desde el micrófono del cuadro de texto. El dictado genera un mensaje editable. Las Actions dependen de las herramientas disponibles en el chat y no se ejecutan en una conversación de voz en vivo. [Dictado de ChatGPT](https://help.openai.com/en/articles/12168547-voice-dictation-faq) · [Modo de voz](https://help.openai.com/en/articles/8400625-voice-mode-faq)

## 3. Conectá el plugin MCP con OAuth

ChatGPT ofrece OAuth, sin autenticación y modo mixto para MCP. Su cliente de MCP no permite configurar un encabezado con una API key personal. Tracker usa el servidor OAuth 2.1 de Supabase con PKCE y un cliente registrado exclusivamente para ChatGPT. El backend verifica firma, emisor, vencimiento, cliente y audiencia. La audiencia se asigna con un hook de Supabase para vincular la credencial al recurso MCP. Las credenciales OAuth solo tienen acceso a los datos de Tracker a través de la Edge Function. [Autenticación de plugins de OpenAI](https://developers.openai.com/plugins/build/auth) · [Servidor MCP en Supabase](https://supabase.com/docs/guides/ai-tools/byo-mcp) · [Personalización de audiencia en Supabase](https://supabase.com/docs/guides/auth/oauth-server/token-security)

1. En **Supabase → Authentication → JWT Signing Keys**, usá una clave asimétrica activa (ES256 o RS256). En **OAuth Server**, habilitá el servidor OAuth 2.1. Configurá **Site URL** con el origen HTTPS donde servís Tracker y **Authorization Path** con `/tracker-oauth.html`. [Configurar OAuth 2.1 en Supabase](https://supabase.com/docs/guides/auth/oauth-server/getting-started)
2. Iniciá el alta de un servidor MCP privado en **ChatGPT → Plugins → + → Add custom MCP server**. En interfaces que mantienen el flujo anterior, usá **Settings → Apps → Advanced settings → Developer mode → Create**. La URL termina en `/functions/v1/tracker-agent/mcp`. Elegí **OAuth** y copiá la URL de retorno exacta que muestre ChatGPT.
3. En **Supabase → Authentication → OAuth Server**, registrá un cliente confidencial dedicado, llamado «Tracker en ChatGPT». Registrá solo esa URL de retorno y usá `client_secret_basic`. Copiá el ID y el secreto del cliente en la configuración OAuth de ChatGPT. Podés dejar deshabilitado el registro dinámico de clientes.
4. La pantalla de consentimiento ya forma parte de la app (`tracker-oauth.html` en la raíz, script en `src/oauth/`). En el deploy (y en `.env.local` para probar) configurá `VITE_OAUTH_CLIENT_ID` con el ID del cliente y `VITE_OAUTH_REDIRECT_URL` con la URL de retorno exacta de ChatGPT, junto a `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (clave **publicable**). Volvé a deployar y verificá que `https://<tu-app>/tracker-oauth.html` abra y diga «Iniciá la conexión desde el plugin de Tracker en ChatGPT».
5. Instalá este **Custom Access Token Hook** en el SQL Editor. Sustituí sus dos valores de configuración por el ID del cliente y la URL MCP exacta. Si tu proyecto ya tiene un hook, añadí la lógica condicional a ese hook. Luego elegilo en **Authentication → Hooks → Custom Access Token**. [Configurar el hook](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook)

   ```sql
   create or replace function public.tracker_mcp_access_token(event jsonb)
   returns jsonb
   language plpgsql
   stable
   set search_path = ''
   as $$
   begin
     -- Según la versión de Supabase Auth, client_id llega arriba o dentro de claims.
     if coalesce(event->>'client_id', event->'claims'->>'client_id') = '<oauth-client-id>' then
       return jsonb_set(event, '{claims,aud}',
         to_jsonb('https://<project-ref>.supabase.co/functions/v1/tracker-agent/mcp'::text));
     end if;
     return event;
   end;
   $$;

   revoke all on function public.tracker_mcp_access_token(jsonb) from public, anon, authenticated;
   grant execute on function public.tracker_mcp_access_token(jsonb) to supabase_auth_admin;
   ```

6. Habilitá ese cliente en el backend. Si la URL de Auth indicada por el descubrimiento OAuth difiere de la del proyecto, configurá también `TRACKER_MCP_AUTH_ISSUER` con el `issuer` exacto de Supabase Auth.

   ```sh
   supabase secrets set --project-ref <project-ref> TRACKER_MCP_OAUTH_CLIENT_ID=<oauth-client-id>
   ```

7. Volvé a ChatGPT, completá la conexión, iniciá sesión en la página de autorización y confirmá el permiso. Escaneá las herramientas e instalá el plugin para tu cuenta. Probá primero `get_overview`; después probá una escritura autorizada y verificá que el registro aparezca en Tracker.

   La creación del plugin se hace en la web. La lectura, escritura y disponibilidad desde otras superficies dependen de tu plan, configuración y permisos. MCP permite registrar la descripción y macros de una foto analizada en el chat. El adjunto en Storage está disponible en el flujo específico de Actions. [Agregar un servidor MCP](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [Disponibilidad y permisos de MCP en ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

### Si OAuth queda pendiente

El endpoint MCP también acepta el token personal para clientes MCP que permitan encabezados propios. Desde ChatGPT, mantené el GPT privado con Actions mientras esté habilitado en tu cuenta. La revisión de Supabase corre con su propio cron.

Si ChatGPT solicita vincularse de nuevo, confirmá que el **Custom Access Token Hook** esté activo, que el cliente coincida y que el `aud` emitido sea exactamente la URL de `/mcp`. Renovación y tareas dependen de que el proveedor y el cliente mantengan un grant con refresh token. Para cortar acceso de inmediato, eliminá o cambiá `TRACKER_MCP_OAUTH_CLIENT_ID`. También podés revocar el grant en Supabase para impedir renovaciones. [Grants de Supabase OAuth](https://supabase.com/docs/guides/auth/oauth-server/oauth-flows) · [Renovación en ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

## 4. Programá la revisión de ChatGPT

1. En un chat normal con el plugin **Tracker** habilitado, pegá [WEEKLY_TASK_PROMPT.md](WEEKLY_TASK_PROMPT.md).
2. Confirmá en **Scheduled / Tareas** que el horario sea **todos los lunes a las 08:00, America/Argentina/Buenos_Aires**.
3. Probá el prompt una vez en el chat y revisá la primera ejecución programada. La documentación de OpenAI no garantiza que una tarea pueda invocar un MCP privado o aprobar sus escrituras en todos los planes y espacios de trabajo. Si la cuenta permite leer pero requiere confirmación para escribir, revisá la propuesta y ejecutala en el chat con el plugin. Si la tarea no puede acceder al plugin, usá el mismo prompt bajo demanda. [Tareas programadas y límites](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt)

## Reglas de la revisión de Supabase

- **Entrenamiento.** Cuenta los días planificados con una sesión, dividido por los días con ítems del plan activo. Las sesiones de días no planificados se mantienen en el historial. Sin días planificados guarda cumplimiento `null`. Para progresar, tiene que haber al menos 85 % de cumplimiento y todas las series planificadas registradas con reps positivas para su día y ejercicio. Compara nombres ignorando mayúsculas y espacios en los extremos. Sube el peso objetivo 2,5 %, redondeado al múltiplo de 0,5 kg más cercano. Si el cumplimiento es menor a 50 %, baja una serie con piso de una, cuando el objetivo de series estaba definido.
- **Comidas.** Cuenta los días dentro del 90–110 % del objetivo de kcal, dividido por siete. Para evaluar un día tiene que haber registros y todos deben incluir kcal. Sin objetivo positivo guarda cumplimiento `null`. Clona el plan y sus objetivos tal cual.
- **Idempotencia.** Guarda una revisión automática por usuario, semana y categoría. Respeta un plan activo de la semana siguiente y deja intactas las revisiones del agente. Conserva la revisión automática que ya existe si se reintenta el job. El cálculo cierra a las 23:00 del domingo y solo incluye los registros presentes al ejecutarse.

## Pruebas locales

Con Deno 2 instalado, corré desde la raíz del repo:

```sh
deno check --config supabase/functions/tracker-agent/deno.json supabase/functions/tracker-agent/index.ts
deno test --config supabase/functions/tracker-agent/deno.json supabase/functions/tracker-agent
```

Los tests usan respuestas simuladas de Supabase. La primera ejecución descarga las dependencias públicas. El límite del backend es de 60 solicitudes autorizadas por usuario y minuto por instancia. Las listas grandes devuelven `next_offset`; si una respuesta resulta demasiado grande, reducí el límite o el rango.
