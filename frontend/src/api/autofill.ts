// Autofill is for signed-in users only, so it is not part of the `Api` interface that switches
// between the backend and the local versions. `?scenario=` uses the fake in `./mockApi.ts`.

import type { AutofillAnswer, AutofillInput, AutofillRow } from '../domain/autofill'
import { authConfigured, currentUserId } from './auth'
import { authHeaders } from './httpApi'
import { mockAutofill } from './mockApi'
import { isSignedIn } from './session'
import { ApiError } from './types'

// Locally the AI service runs apart from the Node API; in production one address serves both.
const baseUrl = ((import.meta.env.VITE_AI_URL || import.meta.env.VITE_API_URL || '') as string).replace(/\/$/, '')
const useMock = new URLSearchParams(window.location.search).has('scenario')
/** The server answers within about 26 s; past this the request is given up. */
const TIMEOUT_MS = 35_000

/** Whether autofill can be used now, needs a sign-in first, or this build has no way to offer it. */
export function autofillAccess(): 'ready' | 'sign-in' | 'unavailable' {
  if (useMock || isSignedIn()) return 'ready'
  return authConfigured ? 'sign-in' : 'unavailable'
}

export async function requestAutofill(input: AutofillInput): Promise<AutofillAnswer> {
  if (useMock) return mockAutofill(input)
  let response: Response
  let answer: unknown
  try {
    response = await fetch(`${baseUrl}/ai/autofill`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    answer = response.ok ? await response.json() : undefined
  } catch {
    throw new ApiError('The server could not be reached.')
  }
  if (!response.ok || !(answer as AutofillAnswer | undefined)?.suggestion) {
    throw new ApiError('The server rejected the request.', response.status)
  }
  return answer as AutofillAnswer
}

// The unsaved rows are kept in this browser, per user, so they survive a reload.

/** Whose rows to load and save, or null for a guest. */
export function autofillOwner(): string | null {
  if (useMock) return 'demo'
  return currentUserId() ?? (import.meta.env.VITE_DEV_USER_ID as string | undefined) ?? null
}

const rowsKey = (owner: string) => `sendoff.autofill.${owner}`

export function loadAutofillRows(owner: string): AutofillRow[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(rowsKey(owner)) ?? '[]')
    return Array.isArray(rows) ? rows.filter((row) => row?.id && row.input && row.state) : []
  } catch {
    return []
  }
}

export function saveAutofillRows(owner: string, rows: AutofillRow[]): void {
  try {
    if (rows.length > 0) localStorage.setItem(rowsKey(owner), JSON.stringify(rows))
    else localStorage.removeItem(rowsKey(owner))
  } catch {
    // Storage blocked or full: the rows just live in this tab.
  }
}
