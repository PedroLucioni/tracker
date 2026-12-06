import { lazy, Suspense } from 'react'
import { MotionConfig } from 'motion/react'
import { AppShell } from './components/AppShell'
import { AuthProvider } from './auth/AuthProvider'
import { AuthGate } from './auth/AuthGate'
import { useHashRoute } from './app/useHashRoute'
import { LoadingScreen } from './components/ui'

const DashboardScreen = lazy(() => import('./screens/DashboardScreen').then(({ DashboardScreen }) => ({ default: DashboardScreen })))
const GoalDetailScreen = lazy(() => import('./screens/GoalDetailScreen').then(({ GoalDetailScreen }) => ({ default: GoalDetailScreen })))
const GoalFormScreen = lazy(() => import('./screens/GoalFormScreen').then(({ GoalFormScreen }) => ({ default: GoalFormScreen })))
const HistoryScreen = lazy(() => import('./screens/HistoryScreen').then(({ HistoryScreen }) => ({ default: HistoryScreen })))
const MetricsScreen = lazy(() => import('./screens/MetricsScreen').then(({ MetricsScreen }) => ({ default: MetricsScreen })))
const SettingsScreen = lazy(() => import('./screens/SettingsScreen').then(({ SettingsScreen }) => ({ default: SettingsScreen })))
const TrainingScreen = lazy(() => import('./screens/TrainingScreen').then(({ TrainingScreen }) => ({ default: TrainingScreen })))
const TrainingLogScreen = lazy(() => import('./screens/TrainingLogScreen').then(({ TrainingLogScreen }) => ({ default: TrainingLogScreen })))
const TrainingPlanScreen = lazy(() => import('./screens/TrainingPlanScreen').then(({ TrainingPlanScreen }) => ({ default: TrainingPlanScreen })))
const AssistantScreen = lazy(() => import('./screens/AssistantScreen').then(({ AssistantScreen }) => ({ default: AssistantScreen })))
const MealsScreen = lazy(() => import('./screens/MealsScreen').then(({ MealsScreen }) => ({ default: MealsScreen })))
const MealLogScreen = lazy(() => import('./screens/MealLogScreen').then(({ MealLogScreen }) => ({ default: MealLogScreen })))
const MealPlanScreen = lazy(() => import('./screens/MealPlanScreen').then(({ MealPlanScreen }) => ({ default: MealPlanScreen })))

function RoutedScreen() {
  const route = useHashRoute()
  const content = route.name === 'new-goal' ? <GoalFormScreen />
    : route.name === 'history' ? <HistoryScreen date={route.date} />
      : route.name === 'metrics' ? <MetricsScreen />
        : route.name === 'goal-detail' ? <GoalDetailScreen goalId={route.goalId} />
          : route.name === 'settings' ? <SettingsScreen />
            : route.name === 'assistant' ? <AssistantScreen />
            : route.name === 'training' ? <TrainingScreen week={route.week} />
              : route.name === 'training-log' ? <TrainingLogScreen />
                : route.name === 'training-plan' ? <TrainingPlanScreen weekStart={route.weekStart} />
                  : route.name === 'meals' ? <MealsScreen date={route.date} />
                    : route.name === 'meal-log' ? <MealLogScreen />
                      : route.name === 'meal-plan' ? <MealPlanScreen weekStart={route.weekStart} />
                        : <DashboardScreen />
  return (
    <AppShell route={route}>
      <Suspense fallback={<LoadingScreen />}>{content}</Suspense>
    </AppShell>
  )
}

export function App() {
  return <MotionConfig reducedMotion="user"><AuthProvider><AuthGate><RoutedScreen /></AuthGate></AuthProvider></MotionConfig>
}
