import { useState } from 'react'

export function errorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return 'Ocurrió un error inesperado.'
}

async function unregisterServiceWorkers() {
  const registrations = await navigator.serviceWorker?.getRegistrations() ?? []
  await Promise.all(registrations.map((registration) => registration.unregister()))
}

async function clearCaches() {
  const names = await window.caches?.keys() ?? []
  await Promise.all(names.map((name) => window.caches.delete(name)))
}

export function FatalError({ message }: { message: string }) {
  const [clearing, setClearing] = useState(false)
  const [clearFailed, setClearFailed] = useState(false)

  async function clearAndReload() {
    setClearing(true)
    setClearFailed(false)
    try {
      await unregisterServiceWorkers()
      await clearCaches()
      window.location.reload()
    } catch {
      setClearFailed(true)
      setClearing(false)
    }
  }

  return (
    <main className="fatalError">
      <section className="fatalError__card" aria-labelledby="fatal-error-title">
        <div role="alert">
          <h1 id="fatal-error-title">No pudimos cargar Tracker</h1>
          <p>{message}</p>
        </div>
        <div className="fatalError__actions">
          <button type="button" className="button button--primary" disabled={clearing} onClick={() => window.location.reload()}>
            Reintentar
          </button>
          <button type="button" className="button button--secondary" disabled={clearing} onClick={clearAndReload}>
            {clearing ? 'Borrando caché…' : 'Borrar caché y recargar'}
          </button>
        </div>
        {clearFailed && <p role="alert">No se pudo borrar la caché. Volvé a intentarlo.</p>}
      </section>
    </main>
  )
}
