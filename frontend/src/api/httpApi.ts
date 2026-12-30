// Talks to the real backend (see backend/). Selected by `VITE_API_URL` in `./index.ts`.

import { parseBoardSettings } from '../domain/boardSettings'
import { toWireHistory, withDerived } from '../domain/statusHistory'
import type { Application } from '../domain/types'
import { getAccessToken } from './auth'
import { ApiError, type Api } from './types'

const baseUrl = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '')
/** The AI service. Locally it runs apart from the Node API; in production one address serves both. */
export const aiUrl = ((import.meta.env.VITE_AI_URL || import.meta.env.VITE_API_URL || '') as string).replace(/\/$/, '')
// Dev-only: the backend's AUTH_MODE=dev trusts this header. Used only when nobody is signed in.
const devUserId = import.meta.env.VITE_DEV_USER_ID as string | undefined

/** Who is asking: the access token, or the dev user id when nobody is signed in. */
export async function authHeaders(): Promise<Record<string, string>> {
  const token = await getAccessToken()
  if (token) return { authorization: `Bearer ${token}` }
  return devUserId ? { 'x-dev-user-id': devUserId } : {}
}

async function request(method: string, path: string, body?: unknown): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(baseUrl + path, {
      method,
      headers: {
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(await authHeaders()),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('The server could not be reached.')
  }

  if (!response.ok) {
    throw new ApiError(
      response.status === 404 && path.startsWith('/applications/')
        ? 'This application no longer exists.'
        : 'The server rejected the request.',
      response.status,
    )
  }
  return response.status === 204 ? undefined : response.json()
}

/**
 * Keeps only what the UI uses (the API also returns createdAt and updatedAt). The API always
 * returns a history: it converts old rows and leaves out retired steps itself.
 */
function toApplication(raw: any): Application {
  return withDerived({
    id: raw.id,
    role: raw.role,
    company: raw.company,
    salary: raw.salary,
    salaryMax: raw.salaryMax ?? null,
    foundAt: raw.foundAt,
    recruiterName: raw.recruiterName,
    recruiterEmail: raw.recruiterEmail,
    notes: raw.notes,
    url: raw.url,
    statusHistory: raw.statusHistory,
    archived: raw.archived,
  })
}

/** The body of a write: the history goes whole, and the derived `status` / `dateApplied` never do. */
function toBody(app: Partial<Application>): Record<string, unknown> {
  const body: Record<string, unknown> = { ...app }
  delete body.status
  delete body.dateApplied
  if (app.statusHistory) body.statusHistory = toWireHistory(app.statusHistory)
  return body
}

/** Adds applications made as a guest, keeping their ids. Ids the account already has are skipped. */
export async function importApplications(items: Application[]): Promise<{ imported: number; skipped: number }> {
  return (await request('POST', '/applications/import', items.map(toBody))) as { imported: number; skipped: number }
}

export const httpApi: Api = {
  async list() {
    const data = (await request('GET', '/applications')) as unknown[]
    return data.map(toApplication)
  },

  async create(draft) {
    return toApplication(await request('POST', '/applications', toBody(draft)))
  },

  async update(id, patch) {
    return toApplication(await request('PATCH', `/applications/${id}`, toBody(patch)))
  },

  async archive(id) {
    return toApplication(await request('PATCH', `/applications/${id}`, { archived: true }))
  },

  async remove(id) {
    await request('DELETE', `/applications/${id}`)
  },

  async getSettings() {
    return parseBoardSettings(await request('GET', '/settings'))
  },

  async saveSettings(settings) {
    return parseBoardSettings(await request('PUT', '/settings', settings))
  },
}
