import './style.css'
import { renderDashboard } from './views/Dashboard.js'
import { renderGoalForm } from './views/GoalForm.js'
import { renderGoalDetail } from './views/GoalDetail.js'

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
