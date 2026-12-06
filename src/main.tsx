import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from './components/ErrorBoundary'
import { FatalError, errorMessage } from './components/FatalError'
import { UpdatePrompt } from './components/UpdatePrompt'
import './app.css'

const root = createRoot(document.getElementById('app')!)

async function start() {
  let content
  try {
    const [{ App }, config] = await Promise.all([
      import('./App'),
      import('./supabaseClient'),
    ])
    const configError = 'supabaseConfigError' in config ? config.supabaseConfigError : null
    content = typeof configError === 'string'
      ? <FatalError message={configError} />
      : <App />
  } catch (error) {
    content = <FatalError message={errorMessage(error)} />
  }

  root.render(
    <StrictMode>
      <ErrorBoundary>
        <UpdatePrompt />
        {content}
      </ErrorBoundary>
    </StrictMode>,
  )
}

void start()
