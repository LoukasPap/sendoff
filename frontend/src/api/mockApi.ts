// In-memory stand-in for the future backend. Everything is async and can fail, so the
// UI exercises the same loading / saving / retry paths it will need against a real API.
//
// Scenarios are chosen with `?scenario=` in the URL:
//   (none)       normal behaviour
//   empty        start with zero applications (first-use state)
//   loading      the initial load never finishes (loading state)
//   load-error   the first load fails; "Retry" succeeds
//   save-error   the first attempt of every save, archive and delete fails; "Retry" succeeds

import { seedApplications } from '../data/seed'
import type { Application, ApplicationDraft } from '../types'
import { ApiError, type Api } from './types'

type Scenario = 'empty' | 'loading' | 'load-error' | 'save-error' | null

const params = new URLSearchParams(window.location.search)
const requested = params.get('scenario')
const scenario: Scenario =
  requested === 'empty' || requested === 'loading' || requested === 'load-error' || requested === 'save-error'
    ? requested
    : null

const LOAD_DELAY = 800
const SAVE_DELAY = 600

let database: Application[] = scenario === 'empty' ? [] : seedApplications.map((a) => ({ ...a }))

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

const clone = (app: Application): Application => ({ ...app })

export const mockApi: Api = {
  /** `attempt` is 1 for the first request and increases with each user-triggered retry. */
  async list(attempt = 1): Promise<Application[]> {
    if (scenario === 'loading') return new Promise<never>(() => {})
    await wait(LOAD_DELAY)
    if (scenario === 'load-error' && attempt === 1) throw new ApiError('The server could not be reached.')
    return database.map(clone)
  },

  async create(draft: ApplicationDraft, attempt = 1): Promise<Application> {
    await wait(SAVE_DELAY)
    if (scenario === 'save-error' && attempt === 1) throw new ApiError('The server could not be reached.')
    const created: Application = { ...draft, id: crypto.randomUUID(), archived: false }
    database = [...database, created]
    return clone(created)
  },

  async update(id: string, patch: Partial<ApplicationDraft>, attempt = 1): Promise<Application> {
    await wait(SAVE_DELAY)
    if (scenario === 'save-error' && attempt === 1) throw new ApiError('The server could not be reached.')
    const current = database.find((a) => a.id === id)
    if (!current) throw new ApiError('This application no longer exists.')
    const updated: Application = { ...current, ...patch }
    database = database.map((a) => (a.id === id ? updated : a))
    return clone(updated)
  },
  async archive(id: string, attempt = 1): Promise<Application> {
    await wait(SAVE_DELAY)
    if (scenario === 'save-error' && attempt === 1) throw new ApiError('The server could not be reached.')
    const current = database.find((a) => a.id === id)
    if (!current) throw new ApiError('This application no longer exists.')
    const archived: Application = { ...current, archived: true }
    database = database.map((a) => (a.id === id ? archived : a))
    return clone(archived)
  },

  async remove(id: string, attempt = 1): Promise<void> {
    await wait(SAVE_DELAY)
    if (scenario === 'save-error' && attempt === 1) throw new ApiError('The server could not be reached.')
    if (!database.some((a) => a.id === id)) throw new ApiError('This application no longer exists.')
    database = database.filter((a) => a.id !== id)
  },
}
