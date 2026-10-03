import './style.css'
import { renderDashboard } from './views/Dashboard.js'
import { renderGoalForm } from './views/GoalForm.js'
import { renderGoalDetail } from './views/GoalDetail.js'
import { renderHistory } from './views/History.js'
import { renderMetrics } from './views/Metrics.js'

const app = document.getElementById('app')

function route() {
  const hash = window.location.hash || '#/'

  if (hash === '#/new') {
    renderGoalForm(app, {
      onSaved: () => {
        window.location.hash = '#/'
      },
      onCancel: () => {
        window.location.hash = '#/'
      },
    })
    return
  }

  if (hash === '#/history') {
    renderHistory(app, null)
    return
  }

  const historyMatch = hash.match(/^#\/history\/(\d{4}-\d{2}-\d{2})$/)
  if (historyMatch) {
    renderHistory(app, historyMatch[1])
    return
  }

  if (hash === '#/metrics') {
    renderMetrics(app)
    return
  }

  const goalMatch = hash.match(/^#\/goal\/(.+)$/)
  if (goalMatch) {
    renderGoalDetail(app, goalMatch[1], {
      onBack: () => {
        window.location.hash = '#/'
      },
    })
    return
  }

  renderDashboard(app)
}

window.addEventListener('hashchange', route)

route()
