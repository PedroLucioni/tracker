import { MotionConfig } from 'motion/react'
import { AppShell } from './components/AppShell'
import { DashboardScreen } from './screens/DashboardScreen'
import { GoalDetailScreen } from './screens/GoalDetailScreen'
import { GoalFormScreen } from './screens/GoalFormScreen'
import { HistoryScreen } from './screens/HistoryScreen'
import { MetricsScreen } from './screens/MetricsScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { AuthProvider } from './auth/AuthProvider'
import { AuthGate } from './auth/AuthGate'
import { useHashRoute } from './app/useHashRoute'

function RoutedScreen() {
  const route = useHashRoute()
  const content = route.name === 'new-goal' ? <GoalFormScreen />
    : route.name === 'history' ? <HistoryScreen date={route.date} />
      : route.name === 'metrics' ? <MetricsScreen />
        : route.name === 'goal-detail' ? <GoalDetailScreen goalId={route.goalId} />
          : route.name === 'settings' ? <SettingsScreen />
          : <DashboardScreen />
  return <AppShell route={route}>{content}</AppShell>
}

export function App() {
  return <MotionConfig reducedMotion="user"><AuthProvider><AuthGate><RoutedScreen /></AuthGate></AuthProvider></MotionConfig>
}
