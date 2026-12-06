import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BarChart3, CalendarClock, Dumbbell, Ellipsis, Home, Plus, Settings, Sparkles, UtensilsCrossed } from 'lucide-react'
import { motion } from 'motion/react'
import { navigate, type Route } from '../app/router'
import './sections.css'

type NavName = 'dashboard' | 'training' | 'assistant' | 'meals' | 'history' | 'metrics' | 'settings'

const primaryItems = [
  { name: 'dashboard', label: 'Inicio', hash: '#/', icon: Home },
  { name: 'training', label: 'Entrenamiento', short: 'Entreno', hash: '#/training', icon: Dumbbell },
  { name: 'assistant', label: 'Asistente', hash: '#/assistant', icon: Sparkles },
  { name: 'meals', label: 'Comidas', hash: '#/meals', icon: UtensilsCrossed },
] as const

/** En el celular estas tres secciones se agrupan bajo "Más"; en escritorio van sueltas en la barra lateral. */
const moreItems = [
  { name: 'history', label: 'Historial', hash: '#/history', icon: CalendarClock },
  { name: 'metrics', label: 'Métricas', hash: '#/metrics', icon: BarChart3 },
  { name: 'settings', label: 'Ajustes', hash: '#/settings', icon: Settings },
] as const

const navItems = [...primaryItems, ...moreItems]

function activeName(route: Route): NavName | null {
  switch (route.name) {
    case 'dashboard': return 'dashboard'
    case 'training': case 'training-log': case 'training-plan': return 'training'
    case 'assistant': return 'assistant'
    case 'meals': case 'meal-log': case 'meal-plan': return 'meals'
    case 'history': return 'history'
    case 'metrics': return 'metrics'
    case 'settings': return 'settings'
    default: return null
  }
}

function MoreMenu({ active }: { active: NavName | null }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const isActive = moreItems.some((item) => item.name === active)

  useEffect(() => {
    if (!open) return
    wrapRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const onPointer = (event: Event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
        return
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      const entries = [...(wrapRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
      if (!entries.length) return
      event.preventDefault()
      const index = entries.indexOf(document.activeElement as HTMLElement)
      const next = event.key === 'ArrowDown' ? (index + 1) % entries.length : (index - 1 + entries.length) % entries.length
      entries[next].focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="moreWrap" ref={wrapRef}>
      <button ref={buttonRef} type="button" className={`bottomNav__item ${isActive || open ? 'is-active' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <span className="bottomNav__icon"><Ellipsis size={21} />{isActive ? <motion.span layoutId="bottom-indicator" className="bottomNav__indicator" /> : null}</span>
        <span>Más</span>
      </button>
      {open ? (
        <div className="moreMenu" role="menu" aria-label="Más secciones">
          {moreItems.map(({ name, label, hash, icon: Icon }) => (
            <button key={name} type="button" role="menuitem" className={`moreMenu__item ${active === name ? 'is-active' : ''}`} aria-current={active === name ? 'page' : undefined} onClick={() => { setOpen(false); navigate(hash) }}>
              <Icon size={20} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function AppShell({ route, children }: { route: Route; children: ReactNode }) {
  const active = activeName(route)
  const showAdd = route.name === 'dashboard'
  return (
    <div className="appShell">
      <aside className="sideRail">
        <button className="brand" onClick={() => navigate('#/')} aria-label="Ir al inicio"><img className="brand__mark" src="/icons/icon.svg" alt="" width={42} height={42} /><span><strong>Tracker</strong><small>rituales personales</small></span></button>
        <nav className="sideNav" aria-label="Navegación principal">
          {navItems.map(({ name, label, hash, icon: Icon }) => <button key={name} className={`navItem ${active === name ? 'is-active' : ''}`} aria-current={active === name ? 'page' : undefined} onClick={() => navigate(hash)}><Icon size={20} /><span>{label}</span>{active === name ? <motion.span layoutId="nav-indicator" className="navItem__indicator" /> : null}</button>)}
        </nav>
      </aside>

      <main className="workspace">
        <motion.div key={`${route.name}-${'date' in route ? route.date ?? '' : ''}-${'goalId' in route ? route.goalId : ''}`} className="workspace__content" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .24 }}>
          {children}
        </motion.div>
      </main>

      {showAdd ? <button className="createFab" onClick={() => navigate('#/new')}><Plus size={20} /><span>Nuevo objetivo</span></button> : null}

      <nav className="bottomNav" aria-label="Navegación principal" style={{ gridTemplateColumns: `repeat(${primaryItems.length + 1},1fr)` }}>
        {primaryItems.map((item) => {
          const { name, label, hash, icon: Icon } = item
          // En la barra de 5 columnas "Entrenamiento" no entra: se muestra abreviado y el nombre accesible sigue completo.
          const short = 'short' in item ? item.short : null
          return <button key={name} className={`bottomNav__item ${active === name ? 'is-active' : ''}`} aria-label={short ? label : undefined} aria-current={active === name ? 'page' : undefined} onClick={() => navigate(hash)}><span className="bottomNav__icon"><Icon size={21} />{active === name ? <motion.span layoutId="bottom-indicator" className="bottomNav__indicator" /> : null}</span><span aria-hidden={short ? true : undefined}>{short ?? label}</span></button>
        })}
        <MoreMenu active={active} />
      </nav>
    </div>
  )
}
