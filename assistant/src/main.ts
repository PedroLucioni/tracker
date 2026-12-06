import { serve } from '@hono/node-server'
import { loadConfig } from './config.js'
import { createApp } from './http.js'
import { createService } from './service.js'
import { scheduledSlot } from './state.js'

async function main() {
  const config = loadConfig()
  const service = await createService(config)
  const app = createApp(config, service)
  const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, ({ port }) => {
    console.log(`Tracker Assistant escucha en el puerto ${port}.`)
  })
  const schedule = () => {
    const slot = scheduledSlot(new Date())
    if (slot) void service.review(slot).catch(() => console.warn('Falló la revisión semanal de Tracker.'))
  }
  const timer = setInterval(schedule, 20_000)
  schedule()
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      clearInterval(timer)
      server.close()
    })
  }
}

main().catch(() => {
  console.error('No pude iniciar Tracker Assistant. Revisá las variables de entorno y el volumen de datos.')
  process.exitCode = 1
})
