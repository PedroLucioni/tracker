import { lazy, Suspense } from 'react'
import { MotionConfig } from 'motion/react'
import { AppShell } from './components/AppShell'
import { useHashRoute } from './app/useHashRoute'
import { LoadingScreen } from './components/ui'

const DashboardScreen = lazy(() => import('./screens/DashboardScreen').then(({ DashboardScreen }) => ({ default: DashboardScreen })))
const GoalDetailScreen = lazy(() => import('./screens/GoalDetailScreen').then(({ GoalDetailScreen }) => ({ default: GoalDetailScreen })))
const GoalFormScreen = lazy(() => import('./screens/GoalFormScreen').then(({ GoalFormScreen }) => ({ default: GoalFormScreen })))
const HistoryScreen = lazy(() => import('./screens/HistoryScreen').then(({ HistoryScreen }) => ({ default: HistoryScreen })))
const MetricsScreen = lazy(() => import('./screens/MetricsScreen').then(({ MetricsScreen }) => ({ default: MetricsScreen })))

function RoutedScreen() {
  const route = useHashRoute()
  const content = route.name === 'new-goal' ? <GoalFormScreen />
    : route.name === 'history' ? <HistoryScreen date={route.date} />
      : route.name === 'metrics' ? <MetricsScreen />
        : route.name === 'goal-detail' ? <GoalDetailScreen goalId={route.goalId} />
          : <DashboardScreen />
  return (
    <AppShell route={route}>
      <Suspense fallback={<LoadingScreen />}>{content}</Suspense>
    </AppShell>
  )
}

export function App() {
  return <MotionConfig reducedMotion="user"><RoutedScreen /></MotionConfig>
}
