import { join } from 'node:path'
import { z } from 'zod'
import { AssistantError } from './errors.js'
import { readOptional, withFileLock, writeAtomic } from './files.js'

export const timeZone = 'America/Argentina/Buenos_Aires'
const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
const offsetFormatter = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' })

export const localDate = (date: Date) => dateFormatter.format(date)

function mondaySlot(day: string) {
  const noon = new Date(`${day}T12:00:00Z`)
  const offset = offsetFormatter.formatToParts(noon).find(({ type }) => type === 'timeZoneName')!.value.slice(3)
  return new Date(`${day}T08:00:00${offset || '+00:00'}`)
}

export function nextReview(now: Date) {
  const today = localDate(now)
  const date = new Date(`${today}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + (8 - date.getUTCDay()) % 7)
  let slot = mondaySlot(date.toISOString().slice(0, 10))
  if (slot <= now) {
    date.setUTCDate(date.getUTCDate() + 7)
    slot = mondaySlot(date.toISOString().slice(0, 10))
  }
  return slot
}

export function scheduledSlot(now: Date) {
  const date = localDate(now)
  const slot = mondaySlot(date)
  const elapsed = now.getTime() - slot.getTime()
  return new Date(`${date}T12:00:00Z`).getUTCDay() === 1 && elapsed >= 0 && elapsed < 60_000 ? date : undefined
}

const stateSchema = z.object({
  model: z.string().optional(),
  daily_cap: z.number().int().positive().default(100),
  usage: z.object({ day: z.string(), used: z.number().int().nonnegative() }).optional(),
  review: z.object({
    last_run: z.string().optional(),
    last_status: z.enum(['ok', 'error']).optional(),
    scheduled_day: z.string().optional(),
  }).default({}),
})
type State = z.infer<typeof stateSchema>

export class StateStore {
  private readonly path: string

  constructor(private readonly directory: string) {
    this.path = join(directory, 'assistant-state.json')
  }

  async read() {
    const raw = await readOptional(this.path)
    return stateSchema.parse(raw ? JSON.parse(raw) : {})
  }

  async update(change: (state: State) => void) {
    return withFileLock(this.directory, 'assistant-state', async () => {
      const state = await this.read()
      change(state)
      await writeAtomic(this.path, JSON.stringify(state))
      return state
    })
  }

  async consume(now: Date) {
    await this.update((state) => {
      const day = localDate(now)
      const used = state.usage?.day === day ? state.usage.used : 0
      if (used >= state.daily_cap) {
        throw new AssistantError('daily_cap', 'Alcanzaste el tope diario de Tracker. Se reinicia a medianoche de Buenos Aires.', 429)
      }
      state.usage = { day, used: used + 1 }
    })
  }
}
