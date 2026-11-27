import { FIELDS, STATUSES, type ApplicationDraft, type FieldKey, type FieldValue, type Status } from './types'
import { isValidISODate } from '../lib/dates'
import { historyProblem, newStep } from './statusHistory'

export type ValidationResult = { ok: true; value: FieldValue } | { ok: false; message: string }

/** Validates one raw editor value and returns the normalised value to persist. */
export function validateField(field: FieldKey, raw: string | number | null): ValidationResult {
  const text = raw === null ? '' : String(raw)
  switch (field) {
    case 'role':
    case 'company': {
      const trimmed = text.trim()
      return trimmed
        ? { ok: true, value: trimmed }
        : { ok: false, message: field === 'role' ? 'Enter a role.' : 'Enter a company.' }
    }
    case 'foundAt':
      return { ok: true, value: text.trim() }
    case 'notes': {
      const normalised = text.replace(/\r\n/g, '\n')
      return { ok: true, value: normalised.trim() === '' ? '' : normalised.trimEnd() }
    }
    case 'salary': {
      const trimmed = text.trim()
      if (trimmed === '') return { ok: true, value: null }
      const amount = Number(trimmed)
      if (!Number.isFinite(amount)) return { ok: false, message: 'Enter a number without € or commas.' }
      if (amount < 0) return { ok: false, message: 'Salary can’t be negative.' }
      return { ok: true, value: amount }
    }
    case 'status':
      return (STATUSES as readonly string[]).includes(text)
        ? { ok: true, value: text }
        : { ok: false, message: `Choose ${STATUSES.slice(0, -1).join(', ')} or ${STATUSES[STATUSES.length - 1]}.` }
    case 'dateApplied':
      if (text === '') return { ok: true, value: null }
      return isValidISODate(text) ? { ok: true, value: text } : { ok: false, message: 'Enter a valid date.' }
  }
}

/** Draft values as typed: everything is a string until validated. */
export interface DraftInput {
  role: string
  company: string
  salary: string
  status: Status
  foundAt: string
  notes: string
  dateApplied: string
  url: string
}

/** A field of the add / edit form: every column, and the job link. */
export type DraftKey = keyof DraftInput

export interface DraftValidation {
  draft: ApplicationDraft | null
  errors: Partial<Record<DraftKey, string>>
  firstInvalid: DraftKey | null
}

export function validateDraft(input: DraftInput, salaryBadInput = false): DraftValidation {
  const errors: Partial<Record<DraftKey, string>> = {}
  const values: Partial<Record<FieldKey, FieldValue>> = {}

  for (const field of FIELDS) {
    if (field === 'salary' && salaryBadInput) {
      errors.salary = 'Enter a number without € or commas.'
      continue
    }
    const result = validateField(field, input[field])
    if (result.ok) values[field] = result.value
    else errors[field] = result.message
  }

  const link = validateLink(input.url)
  if (!link.ok) errors.url = link.message

  const firstInvalid = [...FIELDS, 'url' as const].find((field) => errors[field]) ?? null
  if (firstInvalid) return { draft: null, errors, firstInvalid }

  // A new application starts with its Applied step; a later status picked in the draft row
  // follows it, undated.
  const status = values.status as Status
  const statusHistory = [newStep('Applied', values.dateApplied as string | null)]
  if (status !== 'Applied') statusHistory.push(newStep(status))
  const problem = historyProblem(statusHistory)
  if (problem) return { draft: null, errors: { status: problem }, firstInvalid: 'status' }

  return {
    draft: {
      role: values.role as string,
      company: values.company as string,
      salary: values.salary as number | null,
      foundAt: values.foundAt as string,
      notes: values.notes as string,
      url: link.ok ? link.value : '',
      statusHistory,
    },
    errors,
    firstInvalid: null,
  }
}

/** A job link: empty, or an http(s) address. Returns the trimmed value to save. */
export function validateLink(raw: string): { ok: true; value: string } | { ok: false; message: string } {
  const text = raw.trim()
  if (text === '') return { ok: true, value: '' }
  try {
    const { protocol } = new URL(text)
    if (protocol === 'http:' || protocol === 'https:') return { ok: true, value: text }
  } catch {
    // Not a URL at all; same message.
  }
  return { ok: false, message: 'Enter a link that starts with http:// or https://.' }
}
