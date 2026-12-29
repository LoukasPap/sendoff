/** What `GET /ai/gmail` answers. */
export interface GmailStatus {
  connected: boolean
  /** The connected Gmail address. */
  email: string | null
  /** Google no longer accepts the connection, so it has to be made again. */
  needsReconnect: boolean
}

const OUTCOMES = ['connected', 'cancelled', 'missing-permission', 'wrong-account', 'error'] as const

/** How connecting ended, from `?gmail=` when Google's page sends the browser back. */
export type GmailOutcome = (typeof OUTCOMES)[number]

export const isGmailOutcome = (value: string): value is GmailOutcome => (OUTCOMES as readonly string[]).includes(value)
