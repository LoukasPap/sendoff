// Connecting Gmail, on the AI service. For signed-in users only, like autofill. On the dev server,
// `?scenario=` uses the fake in `./mockApi.ts`.

import { isGmailOutcome, type GmailOutcome, type GmailStatus } from '../domain/gmail'
import { aiUrl, authHeaders } from './httpApi'
import { mockGmailConnect, mockGmailDisconnect, mockGmailStatus } from './mockApi'
import { isSignedIn } from './session'
import { ApiError } from './types'
import { useMock } from './useMock'

const TIMEOUT_MS = 15_000

export const gmailAvailable = (): boolean => useMock || isSignedIn()

async function call(method: string, path: string): Promise<Response> {
  let response: Response
  try {
    response = await fetch(aiUrl + path, { method, headers: await authHeaders(), signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw new ApiError('The server could not be reached.')
  }
  if (!response.ok) throw new ApiError('The server rejected the request.', response.status)
  return response
}

export async function getGmailStatus(): Promise<GmailStatus> {
  if (useMock) return mockGmailStatus()
  const answer = (await (await call('GET', '/ai/gmail')).json()) as Partial<GmailStatus> | null
  return {
    connected: Boolean(answer?.connected),
    email: typeof answer?.email === 'string' ? answer.email : null,
    needsReconnect: Boolean(answer?.needsReconnect),
  }
}

/** Google's consent page. The browser goes there, and Google sends it back to `/?gmail=…`. */
export async function gmailConnectUrl(): Promise<string> {
  if (useMock) return mockGmailConnect()
  const answer = (await (await call('POST', '/ai/gmail/connect')).json()) as { url?: unknown } | null
  if (typeof answer?.url !== 'string') throw new ApiError('The server rejected the request.')
  return answer.url
}

export async function disconnectGmail(): Promise<void> {
  if (useMock) return mockGmailDisconnect()
  await call('DELETE', '/ai/gmail')
}

// Read once when the page loads, and taken out of the address bar.
let returned: GmailOutcome | null = takeOutcome()

function takeOutcome(): GmailOutcome | null {
  const url = new URL(window.location.href)
  const value = url.searchParams.get('gmail')
  if (value === null) return null
  url.searchParams.delete('gmail')
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  return isGmailOutcome(value) ? value : 'error'
}

/** How connecting ended, when this page load is Google sending the browser back. */
export const gmailReturn = (): GmailOutcome | null => returned

/** Called once the outcome has been shown, so it isn't shown again. */
export function clearGmailReturn(): void {
  returned = null
}
