# Publicar Tracker en Hostinger con Coolify v4

Vas a publicar dos servicios en tu VPS. La web de Tracker va en
`https://tracker.tudominio.com` y el asistente en `https://asistente.tudominio.com`.
Supabase sigue alojando la base de datos, el login, las fotos y la Edge Function
`tracker-agent`. Reemplazá `tudominio.com` y `TU_PROJECT_REF` en los ejemplos.

## 1. Configurá el DNS y el HTTPS

1. En el panel donde administrás el DNS de tu dominio, agregá estos registros
   con la **IPv4 pública** que figura en la ficha de tu VPS.

   | Tipo | Nombre | Destino |
   | --- | --- | --- |
   | A | `tracker` | IPv4 pública del VPS |
   | A | `asistente` | IPv4 pública del VPS |

2. En Coolify, verificá que el VPS figure validado en **Servers** y que el
   proxy integrado esté levantado. En el firewall del VPS permití el tráfico
   entrante TCP a `80` y `443`. Coolify recibe esas conexiones y obtiene los
   certificados automáticamente cuando configurás los dominios como HTTPS.
   [DNS en Coolify](https://coolify.io/docs/core/networking/dns) ·
   [Dominios y HTTPS](https://coolify.io/docs/core/networking/domains)

## 2. Prepará Supabase y generá el token

1. En tu proyecto de Supabase, entrá a **Authentication → Users**. Abrí tu
   usuario y copiá el **User UID** (UUID) para `OWNER_USER_ID`. Si el proyecto
   es nuevo, creá el usuario y configurá el acceso privado según el
   [Setup del README](../README.md#setup). Aplicá las migraciones pendientes de
   [`supabase/migrations`](../supabase/migrations) en orden, incluyendo
   `0004_assistant.sql` para el historial del chat.
2. Entrá a **Authentication → URL Configuration**. En **Site URL** guardá
   `https://tracker.tudominio.com`. En **Redirect URLs → Add URL**, agregá esa
   misma URL para retornos de Auth a la web. Si usás una ruta específica para
   recuperación u otro flujo, agregá también su URL HTTPS exacta. Para el
   conector MCP opcional, registrá la URL de retorno que proporciona ChatGPT en
   el **cliente del OAuth Server** y configurá `/tracker-oauth.html` como
   **Authorization Path** según la [guía del conector](agent/SETUP.md#3-conectá-el-plugin-mcp-con-oauth).
   [Redirect URLs de Supabase Auth](https://supabase.com/docs/guides/auth/redirect-urls)
3. En tu computadora, con el repo en la rama de integración y la
   [CLI de Supabase](https://supabase.com/docs/guides/functions/deploy)
   instalada, abrí una terminal en la carpeta de Tracker. Corré:

   ```sh
   supabase login
   supabase projects list
   supabase link --project-ref TU_PROJECT_REF
   supabase functions deploy tracker-agent --project-ref TU_PROJECT_REF
   ```

   Encontrás `TU_PROJECT_REF` en la lista o en el panel de tu proyecto. La
   configuración `verify_jwt = false` en `supabase/config.toml` permite que la
   propia función valide el token personal `trk_…`. Repetí el deploy de la
   función cuando la rama traiga cambios para ella. [Guía de Tracker Agent](agent/SETUP.md#1-prepará-supabase-y-publicá-la-función)
4. En Tracker, iniciá sesión con el usuario cuyo UUID copiaste. Abrí
   **Ajustes → Tokens del agente**, creá un token con nombre «Asistente VPS» y
   copiá el valor completo `trk_…`. Se muestra una sola vez. Podés usar una web
   de Tracker que ya esté desplegada contra el mismo Supabase. Si todavía no
   tenés una, seguí el [Setup local](../README.md#setup) hasta abrir
   `http://localhost:5173` y generá el token ahí.

## 3. Creá los recursos en Coolify

Elegí una de las dos opciones. En ambas usá `https://github.com/PedroLucioni/tracker`
y la rama `t3/audit-ai-tracker-plans` una vez que contenga la web, el asistente y
los archivos de despliegue. Si integraste esos cambios en otra rama, elegí esa.

### Opción A. Un recurso Docker Compose

1. Abrí **Projects → tu proyecto → Production → + New → Public Repository**.
   Pegá la URL de GitHub y hacé clic en **Check Repository**. Elegí el VPS si
   Coolify pide destino.
2. Elegí **Build Pack → Docker Compose** y completá **Branch**. Configurá
   **Base Directory** en `/deploy` y **Docker Compose Location** en
   `/docker-compose.yml`. Guardá y revisá **Docker Compose Content**. Deberías
   ver `web` y `assistant`. La web se construye desde la raíz del repo y el
   asistente desde `assistant/`. Usá el modo Compose administrado por Coolify.
3. Abrí **Domains → Add domain** dos veces. Elegí **HTTPS** y asociá
   `tracker.tudominio.com` al servicio `web` y puerto interno `80`. Asociá
   `asistente.tudominio.com` a `assistant` y puerto `8787`. Si tu versión usa
   campos de URL por servicio, ingresá `https://tracker.tudominio.com` y
   `https://asistente.tudominio.com:8787`. El navegador usa HTTPS por el puerto
   público `443` en ambos casos. Activá **Redirect HTTP to HTTPS** si aparece.
4. Abrí **Environment Variables** y cargá los valores del paso 4. En
   **Advanced → Build → Build arguments**, elegí **Managed manually in
   Dockerfile** si aparece. El Compose entrega las variables de la web a
   `build.args` y las del asistente a `environment`. [Docker Compose en Coolify](https://coolify.io/docs/applications/builds/docker-compose)

### Opción B. Dos recursos Dockerfile

1. Repetí **Projects → tu proyecto → Production → + New → Public Repository →
   Check Repository** por cada recurso. Elegí la misma rama y **Build Pack →
   Dockerfile**. Configurá los campos de **General** así:

   | Recurso | Base Directory | Dockerfile Location | Ports Exposes |
   | --- | --- | --- | --- |
   | `tracker-web` | `/` | `/Dockerfile` | `80` |
   | `tracker-assistant` | `/assistant` | `/Dockerfile` | `8787` |

2. En **Domains → Add domain** de cada recurso elegí **HTTPS** y configurá su
   dominio con el puerto interno de la tabla. En **Environment Variables** de
   cada recurso cargá su tabla del paso 4. En la web, si aparece **Advanced →
   Build → Build arguments**, elegí **Managed manually in Dockerfile**.
3. En el recurso `tracker-assistant` abrí **Persistent Storage → Add → Volume
   Mount**. Usá `assistant-data` como nombre y `/data` como **Destination
   Path**. Dejá vacío **Source Path** para que Docker administre el volumen.
4. Usá el **Healthcheck** que declara cada imagen y dejá desactivado el del
   panel para evitar reemplazarlo. Si necesitás configurar el chequeo en
   Coolify, la web responde a `GET /index.html` en el puerto `80` y el asistente
   a `GET /health` en `8787`, ambos por HTTP interno. El chequeo HTTP del panel
   requiere `curl` o `wget` dentro de la imagen. [Dockerfile en Coolify](https://coolify.io/docs/applications/builds/dockerfile) ·
   [Verificaciones de salud](https://coolify.io/docs/applications/configuration/health-checks)

El volumen `/data` guarda el estado del asistente, incluidos los tokens de
ChatGPT cifrados. Conservá el volumen y la misma `TOKEN_ENCRYPTION_KEY` al
actualizar. Si borrás el volumen, perdés el estado persistido. Si cambiás la
clave, vas a tener que volver a vincular ChatGPT. Respaldá el volumen y guardá
la clave en un lugar seguro. [Volúmenes persistentes en Coolify](https://coolify.io/docs/applications/configuration/persistent-storage)

## 4. Cargá las variables y desplegá

En **Environment Variables → Normal view → Add** ingresá el nombre y el valor.
En Compose, editá las variables detectadas a partir del archivo. En **Build
time** y **Runtime**, elegí el alcance de cada tabla. [Variables en Coolify](https://coolify.io/docs/applications/configuration/environment-variables)

### Web · disponibles durante la compilación

Seleccioná **Available during build** y desactivá **Runtime**. Vite incorpora
estos valores al JavaScript público. Para cambiarlos, guardá y volvé a hacer
**Deploy** para reconstruir la web.

| Variable pública | Valor |
| --- | --- |
| `VITE_SUPABASE_URL` | URL del proyecto, por ejemplo `https://TU_PROJECT_REF.supabase.co`. |
| `VITE_SUPABASE_ANON_KEY` | Clave pública `anon` o `publishable` de **Project Settings → API Keys** en Supabase. |
| `VITE_ASSISTANT_URL` | `https://asistente.tudominio.com`, sin `:8787`. |
| `VITE_OAUTH_CLIENT_ID` | Opcional. ID del cliente del conector MCP. |
| `VITE_OAUTH_REDIRECT_URL` | Opcional. URL de retorno exacta de ChatGPT para ese cliente MCP. |

### Asistente · disponibles en el contenedor

Seleccioná **Not available during build** y activá **Runtime**. Guardá los
secretos en Coolify. Reservá la clave `service_role` de Supabase para el entorno
servidor de Supabase.

| Variable | Valor |
| --- | --- |
| `PORT` | `8787`. Ya fijado en el ejemplo Compose. |
| `DATA_DIR` | `/data`. Ya fijado en Compose y en la imagen del asistente. |
| `TZ` | `America/Argentina/Buenos_Aires`. Ya fijado en Compose y en la imagen del asistente. |
| `SUPABASE_URL` | La misma URL de proyecto que usa la web. |
| `SUPABASE_ANON_KEY` | La misma clave pública que usa la web. |
| `OWNER_USER_ID` | UUID del usuario que inicia sesión en Tracker. |
| `ALLOWED_ORIGIN` | `https://tracker.tudominio.com` sin barra final ni rutas. |
| `TRACKER_AGENT_URL` | `https://TU_PROJECT_REF.supabase.co/functions/v1/tracker-agent`. |
| `TRACKER_AGENT_TOKEN` | **Secreto.** Token `trk_…` del paso 2. |
| `TOKEN_ENCRYPTION_KEY` | **Secreto.** Clave aleatoria de 32 bytes en base64. |

Generá la clave una sola vez con este comando en una terminal con OpenSSL
(por ejemplo, en el VPS). Copiá la salida completa a Coolify y guardá una copia
segura para recuperar el volumen más adelante.

```sh
openssl rand -base64 32
```

Guardá y hacé clic en **Deploy**. En la opción B, hacelo en ambos recursos.
En **Deployment Logs**, esperá a que termine la compilación. En **Runtime
Logs**, podés consultar errores de arranque.

## 5. Vinculá ChatGPT

Lo más simple es hacerlo desde la app: en **Asistente** tocá **Conectar ChatGPT** y seguí los pasos (ver
[Conectá tu cuenta de ChatGPT](agent/ASSISTANT.md#conectá-tu-cuenta-de-chatgpt)). Si preferís la terminal:

En Coolify abrí **Terminal → Filter targets**, elegí el contenedor en ejecución
del servicio `assistant` o del recurso `tracker-assistant`. Si aparece un
selector de modo, elegí **Shell**. Si la terminal está inactiva, revisá
**Servers → tu VPS → Security → General → Terminal access** y verificá que
tu cuenta sea Admin u Owner. [Terminal web de Coolify](https://coolify.io/docs/core/infrastructure/servers/web-terminal)

```sh
conectar-ia preparar-vm
```

Ese comando muestra el identificador del servidor. La autorización con ChatGPT
se completa **en tu computadora** (el navegador vuelve a `127.0.0.1`, que es tu
propia máquina) y la sesión cifrada se pasa al VPS por SSH, como indica la guía
oficial de OpenAI para servidores propios. Seguí los pasos 1 a 5 de
[Conectá tu cuenta de ChatGPT](agent/ASSISTANT.md#conectá-tu-cuenta-de-chatgpt).
Después volvé a Tracker y revisá el estado en **Asistente**.

## 6. Instalá y actualizá la PWA en el iPhone

1. Abrí `https://tracker.tudominio.com` en **Safari**. Tocá **Compartir →
   Agregar a inicio**. Si aparece **Abrir como app web**, activalo y tocá
   **Agregar**. Abrí Tracker desde el ícono e iniciá sesión. [Guía de Apple](https://support.apple.com/es-es/guide/iphone/iphea86e5236/ios)
2. Después de un despliegue, abrí Tracker con conexión y tocá **Actualizar**
   cuando aparezca el aviso. Si seguís viendo la versión anterior, cerrá la
   app desde el selector de apps, cerrá cualquier pestaña de Tracker y volvé a
   abrirla. Como último paso, quitá el ícono y borrá solo los datos del dominio
   en **Ajustes → Apps → Safari → Avanzado → Datos de sitios web**. Luego
   agregala de nuevo desde Safari. Este paso puede cerrar tu sesión.

## 7. Verificá el despliegue

- [ ] Ambos dominios cargan por HTTPS con certificado válido.
- [ ] La web muestra el login. Podés ingresar y ver tus datos.
- [ ] `https://tracker.tudominio.com/tracker-oauth.html` abre la página de consentimiento.
- [ ] `https://asistente.tudominio.com/health` devuelve HTTP 200 y `{"ok":true}`.
- [ ] `https://TU_PROJECT_REF.supabase.co/functions/v1/tracker-agent/openapi.json` devuelve el esquema de la función.
- [ ] En **Asistente** figura la cuenta vinculada y un mensaje de prueba recibe respuesta.
- [ ] Tras reiniciar el contenedor del asistente, la cuenta sigue vinculada.
- [ ] Tracker abre desde el ícono del iPhone.

| Síntoma | Qué revisar |
| --- | --- |
| Web en blanco o aviso de configuración | Confirmá `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` con alcance de compilación y reconstruí la web. Si persiste, actualizá la PWA. |
| `/v1/*` devuelve 401 | Volvé a iniciar sesión. Compará `OWNER_USER_ID` con el UUID del usuario y confirmá que ambos servicios usan el mismo Supabase. Si falla solo una herramienta, verificá que `TRACKER_AGENT_TOKEN` siga activo y que `TRACKER_AGENT_URL` sea la función correcta. |
| CORS o error de red en el navegador | Compará `ALLOWED_ORIGIN` con el origen exacto de Tracker, incluido `https://` y sin barra final. Revisá que `VITE_ASSISTANT_URL` use el dominio HTTPS público. Reiniciá el asistente si cambiaste su entorno y reconstruí la web si cambiaste su URL. |
| Certificado inválido o pendiente | Verificá que ambos registros A apunten al VPS, que un registro AAAA existente apunte a la IPv6 correcta y que el proxy reciba tráfico en `80` y `443`. Revisá el dominio HTTPS y los logs del proxy. [Ayuda de Coolify para Let's Encrypt](https://coolify.io/docs/troubleshoot/dns-and-domains/lets-encrypt-not-working) |
| 404 del proxy o «No available server» | Revisá **Runtime Logs** y el estado del healthcheck. Confirmá que la ruta de Coolify apunta al servicio correcto y a su puerto interno (`80` o `8787`). |
| ChatGPT pide vincularse después de un reinicio | Verificá que el mismo volumen siga montado en `/data` y que la clave de cifrado haya quedado guardada en Coolify. |
