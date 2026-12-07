# Asistente de Tracker

El Asistente usa el plan de ChatGPT de la persona dueña de Tracker, mediante **Sign in with ChatGPT**. Puede consultar tus registros, preparar estimaciones a partir de fotos, registrar comidas y entrenamientos y ejecutar la revisión semanal. La app comprueba tu sesión de Supabase y el servicio usa un token personal de Tracker para llamar a la Edge Function. El historial se guarda en tu proyecto de Supabase y la app reenvía hasta 30 mensajes recientes en cada pedido. ChatGPT recibe ese contexto, incluidas las fotos adjuntas, para responder. [Vista general de Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source)

## Prepará el servicio en Coolify

1. Aplicá las migraciones de Tracker hasta la `0004_assistant.sql` y desplegá la versión de `tracker-agent` que incluye `photo_path`. En la app, entrá a **Ajustes → Tokens del agente** y generá un token `trk_…`. Guardalo como secreto del servicio en Coolify. [Configuración de la Edge Function](SETUP.md)
2. Creá una aplicación con el Dockerfile de `assistant/`, usando `assistant` como contexto de compilación. Publicala con HTTPS, puerto interno `8787` y un volumen persistente con destino `/data`. El proceso corre como usuario `node` (UID 1000). Si montás un directorio del VPS, dale permisos de escritura a ese usuario. Cada instalación usa su propio volumen.
3. Completá las variables de la tabla y desplegá. Configurá `VITE_ASSISTANT_URL` en la app con el origen HTTPS del servicio, para que pueda abrir el Asistente.

| Variable | Valor |
| --- | --- |
| `SUPABASE_URL` | Origen HTTPS del proyecto de Supabase, el mismo que usa la app para los enlaces firmados de fotos. |
| `SUPABASE_ANON_KEY` | Clave pública de Supabase (anon o publishable). |
| `OWNER_USER_ID` | UUID de tu cuenta en **Supabase → Authentication → Users**. |
| `ALLOWED_ORIGIN` | Origen HTTPS de la web de Tracker, sin ruta, por ejemplo `https://tracker.example.com`. |
| `TRACKER_AGENT_URL` | URL base de la Edge Function, con la ruta `/functions/v1/tracker-agent`. |
| `TRACKER_AGENT_TOKEN` | Token personal `trk_…` generado en Ajustes. |
| `TOKEN_ENCRYPTION_KEY` | Clave secreta de 32 bytes aleatorios en base64. Usá la misma clave en tu computadora y en Coolify durante la conexión. |
| `PORT` | Puerto interno, `8787` por defecto. |
| `DATA_DIR` | Destino del volumen en el contenedor, `/data` por defecto. |
| `TZ` | Zona horaria del proceso, `America/Argentina/Buenos_Aires` por defecto. La revisión semanal siempre usa Buenos Aires. |

Podés generar la clave ejecutando este comando una vez en tu computadora. Guardá el resultado como secreto de Coolify y en el archivo local del paso siguiente.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

## Conectá tu cuenta de ChatGPT

### Desde la app (recomendado)

1. En Tracker abrí **Asistente** o **Ajustes → Asistente** y tocá **Conectar ChatGPT**.
2. Tocá **Abrir ChatGPT**, entrá con tu cuenta y aceptá el permiso para usar tu plan.
3. Al terminar, el navegador intenta volver a `http://127.0.0.1:1455/auth/callback?code=…` y muestra que no puede abrir la página. Es lo esperado: para el uso del plan, OpenAI solo acepta volver a `127.0.0.1`.
4. Copiá la dirección completa de la barra, pegala en **Dirección del navegador** y tocá **Terminar conexión**. Tenés 15 minutos desde que tocaste **Conectar ChatGPT**.

El servidor del asistente cambia el código por la sesión, la cifra con `TOKEN_ENCRYPTION_KEY` y la guarda en `/data`. Solo la cuenta dueña (`OWNER_USER_ID`) puede iniciar o terminar la conexión. Si este camino falla, usá el de la terminal.

### Desde la terminal

OpenAI indica completar OAuth en la computadora que abre el navegador y transferir la sesión protegida al VPS por SSH. La dirección `127.0.0.1` en el navegador apunta a tu computadora. [Guía oficial para VMs propias](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms) · [Registro y autorización](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)

1. En Coolify, abrí la pestaña **Terminal** de la aplicación del asistente. Ejecutá `conectar-ia preparar-vm`. Copiá el identificador `urn:uuid:…` que muestra. La sesión cifrada que prepares queda vinculada a ese servidor.
2. En tu computadora, abrí una terminal en la carpeta `assistant/` del mismo repo. Con Node 22.12 o posterior, ejecutá `npm ci` y `npm run build`. Creá un archivo local `.env.local` en esa carpeta con estas dos líneas. Reemplazá el valor de ejemplo con la clave real de Coolify.

   ```dotenv
   DATA_DIR=./data
   TOKEN_ENCRYPTION_KEY=PEGÁ_ACÁ_LA_CLAVE_DE_COOLIFY
   ```

3. Reemplazá `ID_DE_LA_VM` por el identificador del paso 1 y ejecutá lo siguiente desde `assistant/`. Abrí el enlace que imprime la terminal en un navegador de esa misma computadora. Elegí tu cuenta y autorizá el uso de tu plan. El navegador vuelve a `http://127.0.0.1:1455/auth/callback` y el comando genera `data/tracker-transferencia.enc`.

   ```sh
   node --env-file=.env.local bin/conectar-ia.js exportar ID_DE_LA_VM
   ```

4. En la terminal de Coolify podés ejecutar `hostname` para identificar el contenedor. Si hace falta, confirmá el nombre o ID con `docker ps` en el VPS. Desde tu computadora, transferí el archivo usando SSH. Reemplazá `USUARIO@VPS` y `CONTENEDOR` por los valores reales. El usuario SSH necesita permiso para ejecutar `docker exec` en el VPS.

   En Bash:

   ```sh
   ssh USUARIO@VPS "docker exec -i CONTENEDOR conectar-ia importar" < data/tracker-transferencia.enc
   ```

   En PowerShell:

   ```powershell
   Get-Content -Raw data/tracker-transferencia.enc | ssh USUARIO@VPS "docker exec -i CONTENEDOR conectar-ia importar"
   ```

5. Abrí **Asistente** en Tracker y confirmá que aparece tu cuenta conectada. Probá «Mostrame mis objetivos de esta semana». Borrá el archivo de transferencia de la computadora después de confirmar la importación. Conservá el directorio local `data/` con el registro cifrado para reautorizar el mismo cliente si vence la sesión. En ese caso, repetí los pasos 3 y 4 con `reautorizar-vm` en lugar de `exportar`. El VPS renueva los tokens automáticamente. [Cuentas, sesiones y renovación](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)

Para una instalación que corre en tu computadora, `npm run connect` usa el mismo flujo local y guarda la sesión directamente en `DATA_DIR`, con las variables de entorno ya cargadas.

## Uso y revisión semanal

- Tracker no pone un tope propio de mensajes: el único límite es el uso que da tu plan de ChatGPT. Cuando se termina, el chat muestra el aviso «Se terminó el uso de ChatGPT por ahora», con la hora de renovación si ChatGPT la informa, y se habilita solo cuando vuelve. Mientras tanto el servicio no manda más pedidos a ChatGPT.
- La revisión se inicia los lunes a las 08:00 de Buenos Aires, con el servicio en marcha. Si se omitió el horario o falló la revisión, podés ejecutarla desde el Asistente. Si ya tenías una tarea equivalente programada en ChatGPT, dejá una sola programación para evitar dos revisiones. [Prompt de la revisión](WEEKLY_TASK_PROMPT.md)
- Para poner un límite semanal del plan en ChatGPT, abrí **Settings → Usage**, buscá Tracker en el listado de límites por app, abrí **Manage limits** y guardá el porcentaje semanal que quieras asignarle. Si tu cuenta ofrece la opción de usar créditos después del límite, revisala en la misma pantalla. El límite de cinco horas para Plus se comparte con otras apps autorizadas. Ese límite de cinco horas no se aplica a Pro. [Administrar uso en ChatGPT](https://chatgpt.com/settings/usage) · [Reglas de uso por plan](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions#tracking-usage)

## Límites de la preview

- La lista de modelos depende de tu cuenta y espacio. El Asistente usa el primer modelo visible por defecto y permite elegir otro de esa lista. Para fotos, usá un modelo que admita imágenes.
- El servicio admite texto y fotos JPEG de hasta 10 MB por archivo, con hasta 30 MB de imágenes por pedido. La app usa enlaces temporarios de su bucket privado. Si vence el enlace de una foto nueva, volvé a adjuntarla. La preview admite texto, imágenes y archivos según el modelo. El Asistente usa texto e imágenes.
- Cada chat admite hasta 256 KiB de JSON y el asistente ejecuta hasta ocho rondas de herramientas por pedido.
- El servicio envía `store: false` y transmite la respuesta por SSE. La preview limita parámetros y herramientas disponibles. Tracker ejecuta sus herramientas a través de la Edge Function. La transferencia de la sesión a una VM todavía tiene limitaciones de atribución y revocación por host. [Límites de la preview](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) · [Modelos e inferencia](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) · [Sesiones transferidas](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms)
- Si ChatGPT informa un límite, consultá el uso de Tracker y de tu plan. La fecha de reinicio depende del límite que se haya alcanzado. [Administrar uso](https://chatgpt.com/settings/usage) · [Errores y recuperación](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery)

## Desconectá o revocá la cuenta

1. En la terminal del contenedor en Coolify, ejecutá `desconectar-ia`. El comando intenta revocar la sesión renovable y borra el registro y los tokens de ChatGPT guardados en ese volumen.
2. Para revocar el acceso a tu plan, en ChatGPT abrí **Settings → Security and login → Sign in with ChatGPT**, buscá Tracker y elegí desconectarlo. Hacelo también si la terminal avisó que ChatGPT no confirmó la revocación. [Revocar una sesión](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions#end-the-renewable-session)
3. Si también querés cortar el acceso propio de Tracker a tus registros, revocá el token `trk_…` desde **Ajustes → Tokens del agente** en la app.

## Pruebas locales

Desde `assistant/`, con Node 22, ejecutá `npm ci`, `npm run build` y `npm test`. Desde la raíz, probá `deno test --config supabase/functions/tracker-agent/deno.json supabase/functions/tracker-agent`. Las pruebas simulan OpenAI y Supabase.
