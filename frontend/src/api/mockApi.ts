// In-memory stand-in for the future backend. Everything is async and can fail, so the
// UI exercises the same loading / saving / retry paths it will need against a real API.
//
// Scenarios are chosen with `?scenario=` in the URL, in local development only (see useMock.ts):
//   (none)       normal behaviour
//   empty        start with zero applications (first-use state)
//   loading      the initial load never finishes (loading state)
//   load-error   the first load fails; "Retry" succeeds
//   save-error   the first attempt of every save, archive and delete fails; "Retry" succeeds
//
// Every scenario also fakes autofill. A word in the pasted link or description picks the outcome:
//   indeed   (link only) the page can't be read, so the description is asked for
//   busy     the AI is at its limit, so the row retries
//   broken   autofill itself fails
//   expired  the session has ended
//   anything else is filled in, partly by "AI"
//
// It also fakes Gmail: Connect goes straight back to this page as connected, without Google.

import { seedApplications } from '../data/seed'
import { DEFAULT_BOARD_SETTINGS, parseBoardSettings, type BoardSettings } from '../domain/boardSettings'
import type { AutofillAnswer, AutofillInput } from '../domain/autofill'
import type { GmailStatus } from '../domain/gmail'
import { assignIds, historyProblem, withDerived } from '../domain/statusHistory'
import type { Application, ApplicationDraft } from '../domain/types'
import { checkedSalary } from './checkedSalary'
import { ApiError, type Api } from './types'
import { useMock } from './useMock'

type Scenario = 'empty' | 'loading' | 'load-error' | 'save-error' | null

const requested = useMock ? new URLSearchParams(window.location.search).get('scenario') : null
const scenario: Scenario =
  requested === 'empty' || requested === 'loading' || requested === 'load-error' || requested === 'save-error'
    ? requested
    : null

const LOAD_DELAY = 800
const SAVE_DELAY = 600

const clone = (app: Application): Application => ({ ...app, statusHistory: app.statusHistory.map((step) => ({ ...step })) })

// Empty outside the mock, so the demo records are left out of production builds.
let database: Application[] = useMock && scenario !== 'empty' ? seedApplications().map(clone) : []
let settings: BoardSettings = DEFAULT_BOARD_SETTINGS

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

/** Gives new steps their ids and refuses a history the server would refuse. */
function checkedHistory(patch: Partial<ApplicationDraft>): Partial<ApplicationDraft> {
  if (!patch.statusHistory) return patch
  if (historyProblem(patch.statusHistory)) throw new ApiError('The server rejected the request.', 400)
  return { ...patch, statusHistory: assignIds(patch.statusHistory, () => crypto.randomUUID()) }
}

const AUTOFILL_DELAY = 4000

export async function mockAutofill({ url, text }: AutofillInput): Promise<AutofillAnswer> {
  await wait(AUTOFILL_DELAY)
  const words = `${url ?? ''} ${text ?? ''}`.toLowerCase()
  if (words.includes('broken')) throw new ApiError('The server rejected the request.', 500)
  if (words.includes('expired')) throw new ApiError('The server rejected the request.', 401)

  const empty = { url: url ?? null, role: null, company: null, salary: null, foundAt: null, notes: null, sources: {} }
  const unread = (message: string, busy = false): AutofillAnswer => ({ suggestion: empty, message, paste: true, busy })
  if (words.includes('busy')) return unread('Autofill is busy right now. Try again in a minute.', true)
  if (!text && words.includes('indeed')) return unread('This site doesn’t let other apps read its job pages.')

  return {
    suggestion: {
      url: url ?? null,
      role: 'Senior Software Engineer',
      company: 'Northwind Logistics',
      salary: 62000,
      salaryMax: 74000,
      foundAt: url ? 'LinkedIn' : null,
      notes: 'Location: Athens, Greece\nType: Full-time\nHybrid, two days in the office',
      sources: { role: 'page', company: 'page', salary: 'ai', foundAt: 'page', notes: 'ai' },
    },
    message: null,
    paste: false,
    busy: false,
  }
}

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
    const checked = checkedSalary({ salary: null, salaryMax: null }, draft)
    const created = withDerived({ ...draft, ...checkedHistory(draft), ...checked, id: crypto.randomUUID(), archived: false }) as Application
    database = [...database, created]
    return clone(created)
  },

  async update(id: string, patch: Partial<ApplicationDraft>, attempt = 1): Promise<Application> {
    await wait(SAVE_DELAY)
    if (scenario === 'save-error' && attempt === 1) throw new ApiError('The server could not be reached.')
    const current = database.find((a) => a.id === id)
    if (!current) throw new ApiError('This application no longer exists.')
    const updated = withDerived({ ...current, ...checkedHistory(patch), ...checkedSalary(current, patch) })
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

  async getSettings(): Promise<BoardSettings> {
    return { ...settings, hidden: [...settings.hidden] }
  },

  async saveSettings(next: BoardSettings, attempt = 1): Promise<BoardSettings> {
    await wait(SAVE_DELAY)
    if (scenario === 'save-error' && attempt === 1) throw new ApiError('The server could not be reached.')
    settings = parseBoardSettings(next)
    return { ...settings, hidden: [...settings.hidden] }
  },
}

// Kept for the tab, because connecting reloads the page like the real one.
const GMAIL_KEY = 'sendoff.demoGmail'
const GMAIL_DELAY = 600

export async function mockGmailStatus(): Promise<GmailStatus> {
  await wait(GMAIL_DELAY)
  const connected = sessionStorage.getItem(GMAIL_KEY) === 'connected'
  return { connected, email: connected ? 'demo@gmail.com' : null, needsReconnect: false }
}

/** Where Google would send the browser: back to this page, connected. */
export async function mockGmailConnect(): Promise<string> {
  await wait(GMAIL_DELAY)
  sessionStorage.setItem(GMAIL_KEY, 'connected')
  const url = new URL(window.location.href)
  url.searchParams.set('gmail', 'connected')
  return url.toString()
}

export async function mockGmailDisconnect(): Promise<void> {
  await wait(GMAIL_DELAY)
  sessionStorage.removeItem(GMAIL_KEY)
}
