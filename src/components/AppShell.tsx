import type { ReactNode } from 'react'
import { BarChart3, CalendarClock, Home, Plus, Settings } from 'lucide-react'
import { motion } from 'motion/react'
import { navigate, type Route } from '../app/router'

const navItems = [
  { name: 'dashboard', label: 'Inicio', hash: '#/', icon: Home },
  { name: 'history', label: 'Historial', hash: '#/history', icon: CalendarClock },
  { name: 'metrics', label: 'Métricas', hash: '#/metrics', icon: BarChart3 },
  { name: 'settings', label: 'Ajustes', hash: '#/settings', icon: Settings },
] as const

function activeName(route: Route) {
  if (route.name === 'history') return 'history'
  if (route.name === 'metrics') return 'metrics'
  if (route.name === 'dashboard') return 'dashboard'
  if (route.name === 'settings') return 'settings'
  return null
}

export function AppShell({ route, children }: { route: Route; children: ReactNode }) {
  const active = activeName(route)
  const showAdd = route.name === 'dashboard'
  return (
    <div className="appShell">
      <aside className="sideRail">
        <button className="brand" onClick={() => navigate('#/')} aria-label="Ir al inicio"><img className="brand__mark" src="/icons/icon.svg" alt="" width={42} height={42} /><span><strong>Tracker</strong><small>rituales personales</small></span></button>
        <nav className="sideNav" aria-label="Navegación principal">
          {navItems.map(({ name, label, hash, icon: Icon }) => <button key={name} className={`navItem ${active === name ? 'is-active' : ''}`} onClick={() => navigate(hash)}><Icon size={20} /><span>{label}</span>{active === name ? <motion.span layoutId="nav-indicator" className="navItem__indicator" /> : null}</button>)}
        </nav>
      </aside>

      <main className="workspace">
        <motion.div key={`${route.name}-${'date' in route ? route.date ?? '' : ''}-${'goalId' in route ? route.goalId : ''}`} className="workspace__content" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .24 }}>
          {children}
        </motion.div>
      </main>

      {showAdd ? <button className="createFab" onClick={() => navigate('#/new')}><Plus size={20} /><span>Nuevo objetivo</span></button> : null}

      <nav className="bottomNav" aria-label="Navegación principal" style={{ gridTemplateColumns: `repeat(${navItems.length},1fr)` }}>
        {navItems.map(({ name, label, hash, icon: Icon }) => <button key={name} className={`bottomNav__item ${active === name ? 'is-active' : ''}`} onClick={() => navigate(hash)}><span className="bottomNav__icon"><Icon size={21} />{active === name ? <motion.span layoutId="bottom-indicator" className="bottomNav__indicator" /> : null}</span><span>{label}</span></button>)}
      </nav>
    </div>
  )
}
