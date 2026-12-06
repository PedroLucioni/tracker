import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarCheck, CalendarPlus, Copy, Flame, Pencil, Percent, Plus, Trash2, UtensilsCrossed } from 'lucide-react'
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingScreen, ScreenHeader, Toast } from '../components/ui'
import { ChartCard } from '../components/Charts'
import { MealDayNav } from '../components/MealDayNav'
import { MealLogCard } from '../components/MealLogCard'
import { MealMacroBars } from '../components/MealMacroBars'
import { MealPlanView } from '../components/MealPlanView'
import { MealReviewCard } from '../components/MealReviewCard'
import { MealWeekChart } from '../components/MealWeekChart'
import '../components/sections.css'
import { errorMessage, formatNumber, formatPercent } from '../lib/forms'
import {
  copyMealPlan, deleteMealLog, deleteMealPlan, getMealPhotoUrls, getMealWeek, groupBySlot, listMealLogsForWeek, macroTargets,
  mealWeekCompliance, planItemsForDay, SLOT_LABELS, sumMacros, type MealWeek,
} from '../lib/meals'
import { getLatestReviews, type LatestReviews } from '../lib/reviews'
import type { MealLog } from '../lib/types'
import { dateKeyInZone, dayOfWeek, shiftWeek, todayKey, weekStartOf } from '../lib/week'
import { navigate } from '../app/router'

interface Data {
  week: MealWeek | null
  logs: MealLog[]
  reviews: LatestReviews | null
}

/** Diario del día, plan semanal, cumplimiento y última revisión (#/meals). */
export function MealsScreen({ date: dateParam }: { date?: string }) {
  const today = todayKey()
  const date = dateParam ?? today
  const weekStart = weekStartOf(date)
  const [data, setData] = useState<Data | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [photos, setPhotos] = useState<{ urls: Record<string, string>; failed: boolean }>({ urls: {}, failed: false })
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null)
  const [confirm, setConfirm] = useState<{ kind: 'plan' } | { kind: 'log'; log: MealLog } | null>(null)
  const toastTimer = useRef<number | null>(null)

  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current) }, [])
  const showToast = (message: string, tone: 'success' | 'error' = 'success') => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    setToast({ message, tone })
    toastTimer.current = window.setTimeout(() => setToast(null), 3000)
  }

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    void (async () => {
      try {
        const [week, logs, reviews] = await Promise.all([getMealWeek(weekStart), listMealLogsForWeek(weekStart), getLatestReviews('meals')])
        if (cancelled) return
        setData({ week, logs, reviews })
        setStatus('ready')
      } catch (cause) {
        if (cancelled) return
        setError(errorMessage(cause, 'No se pudieron cargar las comidas.'))
        setStatus('error')
      }
    })()
    return () => { cancelled = true }
  }, [weekStart, reloadKey])

  const dayLogs = useMemo(() => (data?.logs ?? []).filter((log) => dateKeyInZone(log.eaten_at) === date), [data, date])

  // Las fotos se firman aparte para no frenar el resto de la pantalla.
  useEffect(() => {
    const paths = dayLogs.flatMap((log) => log.photo_path ? [log.photo_path] : [])
    if (!paths.length) { setPhotos({ urls: {}, failed: false }); return }
    let cancelled = false
    getMealPhotoUrls(paths).then((urls) => { if (!cancelled) setPhotos({ urls, failed: paths.some((path) => !urls[path]) }) }, () => { if (!cancelled) setPhotos({ urls: {}, failed: true }) })
    return () => { cancelled = true }
  }, [dayLogs])

  const reload = () => setReloadKey((key) => key + 1)
  const goToDate = (next: string) => navigate(next === today ? '#/meals' : `#/meals/day/${next}`)
  const compliance = useMemo(() => data ? mealWeekCompliance(weekStart, data.week?.plan ?? null, data.logs, today) : null, [data, weekStart, today])

  const copyPrevious = async () => {
    setBusy(true)
    try {
      await copyMealPlan(shiftWeek(weekStart, -1), weekStart)
      showToast('Plan copiado de la semana anterior')
      reload()
    } catch (cause) {
      showToast(errorMessage(cause, 'No se pudo copiar el plan.'), 'error')
    } finally { setBusy(false) }
  }

  const confirmDelete = async () => {
    if (!confirm || !data) return
    setBusy(true)
    try {
      if (confirm.kind === 'plan' && data.week) await deleteMealPlan(data.week.plan.id)
      else if (confirm.kind === 'log') await deleteMealLog(confirm.log)
      showToast(confirm.kind === 'plan' ? 'Plan eliminado' : 'Comida eliminada')
      setConfirm(null)
      reload()
    } catch (cause) {
      showToast(errorMessage(cause, 'No se pudo eliminar.'), 'error')
    } finally { setBusy(false) }
  }

  const header = <ScreenHeader eyebrow="Comidas" title="Tu alimentación" description="Lo que comiste hoy, lo que te toca y cómo viene la semana." actions={<Button onClick={() => navigate('#/meals/log')}><Plus size={18} aria-hidden="true" />Registrar comida</Button>} />
  if (status === 'loading' && !data) return <div className="screen">{header}<LoadingScreen cards={3} /></div>
  if (status === 'error' || !data || !compliance) return <div className="screen">{header}<ErrorState message={error} onRetry={reload} /></div>

  const plan = data.week
  const targets = macroTargets(plan?.plan ?? null)
  const totals = sumMacros(dayLogs)
  const planned = plan ? planItemsForDay(plan.items, dayOfWeek(date)) : []
  const target = plan?.plan.target_kcal ?? null

  return (
    <div className="screen" aria-busy={status === 'loading'}>
      {header}
      <MealDayNav date={date} days={compliance.days} onChange={goToDate} />
      <div className="sectionStack">
        <section aria-labelledby="meals-diary-title">
          <div className="sectionHead"><div><h2 id="meals-diary-title">Diario del día</h2><p>{dayLogs.length ? `${dayLogs.length} ${dayLogs.length === 1 ? 'comida' : 'comidas'}` : 'Sin comidas registradas'}</p></div></div>
          <MealMacroBars totals={totals} targets={targets} />
          {totals.missingKcal > 0 ? <p className="infoNote" style={{ marginTop: 10 }}>{totals.missingKcal === 1 ? 'Una comida no tiene calorías cargadas' : `${totals.missingKcal} comidas no tienen calorías cargadas`}: el total puede quedar corto.</p> : null}
          {photos.failed ? <p className="infoNote" style={{ marginTop: 10 }}>No pudimos cargar algunas fotos. Recargá para reintentar.</p> : null}
          <div style={{ marginTop: 16 }}>
            {dayLogs.length === 0 ? <EmptyState icon={<UtensilsCrossed size={34} />} title="Nada registrado este día" description={planned.length ? 'Tenés comidas planificadas abajo. Cuando comas, registralo para ver el avance.' : 'Registrá lo que comés, con foto si querés.'} action={<Button onClick={() => navigate('#/meals/log')}><Plus size={18} aria-hidden="true" />Registrar comida</Button>} /> : (
              <div className="mealLogList">
                {groupBySlot(dayLogs).map((group) => (
                  <div key={group.slot ?? 'otras'} className="mealSlotGroup">
                    <h3>{group.slot ? SLOT_LABELS[group.slot] : 'Otras'}</h3>
                    {group.entries.map((log) => <MealLogCard key={log.id} log={log} photoUrl={log.photo_path ? photos.urls[log.photo_path] : undefined} photoFailed={Boolean(log.photo_path) && photos.failed && !photos.urls[log.photo_path as string]} onDelete={(target) => setConfirm({ kind: 'log', log: target })} />)}
                  </div>
                ))}
              </div>
            )}
          </div>
          {planned.length ? (
            <details style={{ marginTop: 16 }}>
              <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)', fontWeight: 700, minHeight: 44, display: 'flex', alignItems: 'center' }}>Plan para este día ({planned.length})</summary>
              <ul className="itemList" style={{ marginTop: 8 }}>
                {planned.map((item) => <li key={item.id}><span className="itemList__slot">{SLOT_LABELS[item.meal_slot]}</span><strong>{item.description}</strong>{item.kcal !== null ? <span>{formatNumber(item.kcal, 0)} kcal</span> : null}</li>)}
              </ul>
            </details>
          ) : null}
        </section>

        <section aria-labelledby="meals-plan-title">
          <div className="sectionHead">
            <div><h2 id="meals-plan-title">Plan semanal</h2></div>
            {plan ? (
              <div className="sectionHead__actions">
                <Button variant="secondary" className="button--small" onClick={() => navigate(`#/meals/plan/${weekStart}`)}><Pencil size={16} aria-hidden="true" />Editar</Button>
                <Button variant="danger" className="button--small" onClick={() => setConfirm({ kind: 'plan' })}><Trash2 size={16} aria-hidden="true" />Eliminar</Button>
              </div>
            ) : null}
          </div>
          {plan ? <MealPlanView plan={plan.plan} items={plan.items} /> : (
            <EmptyState icon={<UtensilsCrossed size={34} />} title="Esta semana no tiene plan" description="Definí objetivos diarios y comidas por franja, o copiá el plan de la semana anterior."
              action={<div className="headerActions" style={{ justifyContent: 'center' }}><Button onClick={() => navigate(`#/meals/plan/${weekStart}`)}><CalendarPlus size={18} aria-hidden="true" />Crear plan</Button><Button variant="secondary" loading={busy} onClick={() => void copyPrevious()}><Copy size={18} aria-hidden="true" />Copiar semana anterior</Button></div>} />
          )}
        </section>

        <section aria-labelledby="meals-compliance-title">
          <div className="sectionHead"><div><h2 id="meals-compliance-title">Cumplimiento semanal</h2><p>Un día cumple si todas sus comidas tienen calorías y el total queda a ±10 % del objetivo.</p></div></div>
          <div className="statGrid">
            <article><span><CalendarCheck size={16} aria-hidden="true" />Días en objetivo</span><strong>{target ? `${compliance.daysWithinTarget} de ${compliance.consideredDays}` : '—'}</strong><small>{target ? 'días transcurridos' : 'Falta el objetivo calórico'}</small></article>
            <article><span><Percent size={16} aria-hidden="true" />Cumplimiento</span><strong>{formatPercent(compliance.adherence)}</strong><small>de la semana</small></article>
            <article><span><UtensilsCrossed size={16} aria-hidden="true" />Días con registro</span><strong>{compliance.loggedDays}</strong><small>{compliance.measuredDays} con calorías completas</small></article>
            <article><span><Flame size={16} aria-hidden="true" />Promedio diario</span><strong>{compliance.averages ? `${formatNumber(compliance.averages.kcal, 0)} kcal` : '—'}</strong><small>{compliance.averages ? `${compliance.averages.protein_g} g de proteína` : 'sin registros'}</small></article>
          </div>
          <ChartCard title="Calorías por día" caption={target ? 'La línea punteada marca el objetivo diario.' : 'Cargá un objetivo calórico en el plan para ver la línea de referencia.'}><MealWeekChart days={compliance.days} target={target} /></ChartCard>
          <div className="chartLegend chartLegend--metrics"><span><i className="legendDot legendDot--success" />En objetivo</span><span><i className="legendDot legendDot--accent" />Por debajo</span><span><i className="legendDot legendDot--danger" />Por encima</span><span><i className="legendDot legendDot--neutral" />Sin datos</span></div>
        </section>

        <MealReviewCard reviews={data.reviews} />
      </div>

      <ConfirmDialog open={confirm !== null} pending={busy} title={confirm?.kind === 'plan' ? '¿Eliminar el plan de comidas?' : '¿Eliminar esta comida?'} description={confirm?.kind === 'plan' ? 'Se borran los objetivos y las comidas planificadas de esta semana. Tus registros se conservan.' : 'Se borra el registro y su foto. No se puede deshacer.'} confirmLabel="Eliminar" onConfirm={() => void confirmDelete()} onClose={() => setConfirm(null)} />
      <Toast message={toast?.message ?? null} tone={toast?.tone} />
    </div>
  )
}
