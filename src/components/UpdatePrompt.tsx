import { useRegisterSW } from 'virtual:pwa-register/react'

export function UpdatePrompt() {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW()

  if (!needRefresh) return null

  return (
    <aside className="toast updatePrompt" aria-label="Actualización de Tracker">
      <span role="status">Hay una versión nueva</span>
      <button type="button" className="button button--primary" onClick={() => void updateServiceWorker()}>
        Actualizar
      </button>
    </aside>
  )
}
