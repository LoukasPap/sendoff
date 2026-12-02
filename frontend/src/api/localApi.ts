// Guest mode: applications live in this browser's localStorage as one JSON array.
// Same contract as httpApi, so the UI does not know which one it is talking to.

import { monotonicFactory } from 'ulid'
import { parseBoardSettings } from '../domain/boardSettings'
import { assignIds, dropRetired, historyProblem, legacyHistory, withDerived } from '../domain/statusHistory'
import type { Application, ApplicationDraft, Status } from '../domain/types'
import { checkedSalary } from './checkedSalary'
import { ApiError, type Api } from './types'

const STORAGE_KEY = 'sendoff.applications'
const SETTINGS_KEY = 'sendoff.board'

// ULIDs sort by creation time, like the ids the backend creates, so an imported
// application keeps its place in the table. Monotonic keeps two ids made in the
// same millisecond in order.
const newId = monotonicFactory()

/** What is stored: the derived `status` and `dateApplied` are left out. */
type Stored = Omit<Application, 'status' | 'dateApplied'>

/**
 * Items saved before histories have a single `status` and `dateApplied`. They are converted the
 * way the server converts its old rows, and rewritten in the new shape on the next save.
 */
function fromStored(raw: any): Application {
  const { status, dateApplied, statusHistory, ...rest } = raw as Stored & { status?: Status; dateApplied?: string | null }
  return withDerived({
    ...rest,
    // Saved before salary ranges: a single value.
    salaryMax: rest.salaryMax ?? null,
    statusHistory: Array.isArray(statusHistory) ? dropRetired(statusHistory) : legacyHistory(status, dateApplied),
  })
}

function toStored(app: Application): Stored {
  const stored: Partial<Application> = { ...app }
  delete stored.status
  delete stored.dateApplied
  return stored as Stored
}

function read(): Application[] {
  let items: unknown[]
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    items = raw ? (JSON.parse(raw) as unknown[]) : []
  } catch {
    // Failing is safer than returning [] here: the next save would overwrite what is stored.
    throw new ApiError('The saved applications could not be read from this browser.')
  }
  return items.map(fromStored)
}

function write(applications: Application[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(applications.map(toStored)))
  } catch {
    throw new ApiError('Saving to this browser failed. Storage may be full or blocked.')
  }
}

/** Gives new steps their ids and refuses a history the server would refuse. */
function checkedHistory(patch: Partial<ApplicationDraft>): Partial<ApplicationDraft> {
  if (!patch.statusHistory) return patch
  if (historyProblem(patch.statusHistory)) throw new ApiError('The server rejected the request.', 400)
  return { ...patch, statusHistory: assignIds(patch.statusHistory, newId) }
}

/** Everything saved in this browser, for moving it to the account after sign-in. */
export const readGuestApplications = read

export function clearGuestApplications(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage blocked: nothing was saved here to begin with.
  }
}

function change(id: string, patch: Partial<Application>): Application {
  const applications = read()
  const current = applications.find((a) => a.id === id)
  if (!current) throw new ApiError('This application no longer exists.', 404)
  const updated = withDerived({ ...current, ...checkedSalary(current, patch) })
  write(applications.map((a) => (a.id === id ? updated : a)))
  return updated
}

// The methods are async only to match the Api contract. `attempt` is ignored: nothing here
// fails the way a network request can, so a retry is never needed to succeed.
export const localApi: Api = {
  async list() {
    return read()
  },

  async create(draft: ApplicationDraft) {
    const checked = checkedSalary({ salary: null, salaryMax: null }, draft)
    const created = withDerived({ ...draft, ...checkedHistory(draft), ...checked, id: newId(), archived: false }) as Application
    write([...read(), created])
    return created
  },

  async update(id, patch) {
    return change(id, checkedHistory(patch))
  },

  async archive(id) {
    return change(id, { archived: true })
  },

  async remove(id) {
    const applications = read()
    if (!applications.some((a) => a.id === id)) throw new ApiError('This application no longer exists.', 404)
    write(applications.filter((a) => a.id !== id))
  },

  async getSettings() {
    try {
      return parseBoardSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}'))
    } catch {
      return parseBoardSettings({})
    }
  },

  async saveSettings(settings) {
    const saved = parseBoardSettings(settings)
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(saved))
    } catch {
      throw new ApiError('Saving to this browser failed. Storage may be full or blocked.')
    }
    return saved
  },
}
