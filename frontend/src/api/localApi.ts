// Guest mode: applications live in this browser's localStorage as one JSON array.
// Same contract as httpApi, so the UI does not know which one it is talking to.

import { monotonicFactory } from 'ulid'
import type { Application, ApplicationDraft } from '../types'
import { ApiError, type Api } from './types'

const STORAGE_KEY = 'sendoff.applications'

// ULIDs sort by creation time, like the ids the backend creates, so an imported
// application keeps its place in the table. Monotonic keeps two ids made in the
// same millisecond in order.
const newId = monotonicFactory()

function read(): Application[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Application[]) : []
  } catch {
    // Failing is safer than returning [] here: the next save would overwrite what is stored.
    throw new ApiError('The saved applications could not be read from this browser.')
  }
}

function write(applications: Application[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(applications))
  } catch {
    throw new ApiError('Saving to this browser failed. Storage may be full or blocked.')
  }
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
  const updated: Application = { ...current, ...patch }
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
    const created: Application = { ...draft, id: newId(), archived: false }
    write([...read(), created])
    return created
  },

  async update(id, patch) {
    return change(id, patch)
  },

  async archive(id) {
    return change(id, { archived: true })
  },

  async remove(id) {
    const applications = read()
    if (!applications.some((a) => a.id === id)) throw new ApiError('This application no longer exists.', 404)
    write(applications.filter((a) => a.id !== id))
  },
}
