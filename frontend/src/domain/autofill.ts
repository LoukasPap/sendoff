// Autofill: the answer of `POST /ai/autofill`, and the rows that wait for it and its review.

import { todayISO } from '../lib/dates'
import { validateLink, type DraftInput, type DraftKey } from './validation'

/** What is sent: the job's link, a pasted description, or both. */
export interface AutofillInput {
  url?: string
  text?: string
}

/** The server's limits on the two inputs. */
export const MAX_URL_LENGTH = 2000
export const MAX_TEXT_LENGTH = 50_000

export type AutofillField = 'role' | 'company' | 'salary' | 'foundAt' | 'notes'

/** Every field can be null: nothing was found for it. */
export interface AutofillSuggestion {
  url: string | null
  role: string | null
  company: string | null
  /** A whole yearly amount in EUR; the lower end of a range. */
  salary: number | null
  /** The upper end of a range. */
  salaryMax?: number | null
  foundAt: string | null
  notes: string | null
  /** Where each filled field came from: the site's own data, or the AI. */
  sources: Partial<Record<AutofillField, 'page' | 'ai'>>
}

export interface AutofillAnswer {
  suggestion: AutofillSuggestion
  /** Why no role was found; null when one was. */
  message: string | null
  /** No role was found: ask for the job's description. */
  paste: boolean
  /** No role was found only because the AI was at its limit. */
  busy: boolean
}

export type AutofillState = 'waiting' | 'processing' | 'needs-description' | 'needs-review' | 'failed' | 'signed-out'

/** One unsaved application being filled. Nothing of it is on the server. */
export interface AutofillRow {
  id: string
  input: AutofillInput
  state: AutofillState
  /** Orders the line: first in, first out. */
  queuedAt: number
  /** Busy answers so far. */
  retries: number
  /** After a busy answer: when to try again. */
  notBefore?: number
  startedAt?: number
  /** The answer is in and the progress bar is filling up. */
  finishing?: boolean
  message?: string
  suggestion?: AutofillSuggestion
}

/** At most this many requests run at once. */
export const MAX_RUNNING = 3
export const MAX_BUSY_RETRIES = 3
export const BUSY_DELAY_MS = 20_000

export const AUTOFILL_BROKEN = 'Autofill isn’t working right now. You can add the application yourself.'

export function newRow(id: string, input: AutofillInput, now: number): AutofillRow {
  return { id, input, state: 'waiting', queuedAt: now, retries: 0 }
}

/** Puts a row (back) in line with a fresh count of retries. */
export function requeue(row: AutofillRow, input: AutofillInput, now: number): AutofillRow {
  return newRow(row.id, input, now)
}

function settled({ id, input, queuedAt, retries }: AutofillRow): Pick<AutofillRow, 'id' | 'input' | 'queuedAt' | 'retries'> {
  return { id, input, queuedAt, retries }
}

export function afterAnswer(row: AutofillRow, answer: AutofillAnswer, now: number): AutofillRow {
  const base = settled(row)
  if (answer.busy && row.retries < MAX_BUSY_RETRIES) {
    return { ...base, state: 'waiting', queuedAt: now, retries: row.retries + 1, notBefore: now + BUSY_DELAY_MS }
  }
  if (answer.paste) {
    return { ...base, state: row.input.text ? 'failed' : 'needs-description', message: answer.message ?? AUTOFILL_BROKEN }
  }
  return { ...base, state: 'needs-review', suggestion: answer.suggestion }
}

/** `status` is the HTTP status, or 0 when the server could not be reached. */
export function afterError(row: AutofillRow, status: number): AutofillRow {
  return status === 401
    ? { ...settled(row), state: 'signed-out', message: 'Your session expired.' }
    : { ...settled(row), state: 'failed', message: AUTOFILL_BROKEN }
}

/** Rows read back after a reload: whatever was unfinished goes back in line. */
export function restoreRow(row: AutofillRow): AutofillRow {
  return row.state === 'processing' || row.state === 'signed-out' ? { ...settled(row), state: 'waiting' } : row
}

/** What a review form starts with, and which of its fields the AI filled. */
export interface DraftPrefill {
  values: DraftInput
  ai: DraftKey[]
}

export function prefillFrom(row: AutofillRow): DraftPrefill {
  const suggestion = row.suggestion
  // The review form has no link field, so a link that cannot be saved is left out.
  const link = validateLink(suggestion?.url ?? row.input.url ?? '')
  const values: DraftInput = {
    role: suggestion?.role ?? '',
    company: suggestion?.company ?? '',
    salary: suggestion?.salary == null ? '' : String(suggestion.salary),
    salaryMax: suggestion?.salaryMax == null ? '' : String(suggestion.salaryMax),
    status: 'Applied',
    foundAt: suggestion?.foundAt ?? '',
    // Autofill never fills the recruiter.
    recruiterName: '',
    recruiterEmail: '',
    notes: suggestion?.notes ?? '',
    dateApplied: todayISO(),
    url: link.ok ? link.value : '',
  }
  const ai = Object.entries(suggestion?.sources ?? {})
    .filter(([, source]) => source === 'ai')
    .map(([field]) => field as AutofillField)
  return { values, ai }
}

/** Names a row before its role is known: the link without its scheme, or the pasted text. */
export function inputLabel({ url }: AutofillInput): string {
  return url ? url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : 'Pasted description'
}
