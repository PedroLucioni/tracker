import './style.css'
import { supabase } from './supabaseClient.js'
import { renderLogin } from './views/Login.js'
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

function renderApp(session) {
  if (!session) {
    renderLogin(app)
    return
  }
  route()
}

window.addEventListener('hashchange', () => {
  supabase.auth.getSession().then(({ data }) => renderApp(data.session))
})

supabase.auth.onAuthStateChange((_event, session) => {
  renderApp(session)
})

supabase.auth.getSession().then(({ data }) => renderApp(data.session))
