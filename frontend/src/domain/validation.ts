import { FIELDS, STATUSES, type ApplicationDraft, type FieldKey, type FieldValue, type RecruiterContact, type SalaryRange, type Status } from './types'
import { isValidISODate } from '../lib/dates'
import { salaryProblem } from './salary'
import { historyProblem, newStep } from './statusHistory'

export type ValidationResult = { ok: true; value: FieldValue } | { ok: false; message: string }

const NOT_A_NUMBER = 'Enter a number without € or commas.'

export type SalaryValidation =
  | { ok: true; value: SalaryRange }
  | { ok: false; errors: Partial<Record<'salary' | 'salaryMax', string>> }

/** An amount as typed: blank is null, anything else must be a number. */
function parseAmount(raw: string): number | null | typeof NOT_A_NUMBER {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const amount = Number(trimmed)
  return Number.isFinite(amount) ? amount : NOT_A_NUMBER
}

/** Validates the typed ends of a salary range with the server's rules; the maximum is optional. */
export function validateSalaryRange(min: string, max: string): SalaryValidation {
  const salary = parseAmount(min)
  const salaryMax = parseAmount(max)
  const errors: Partial<Record<'salary' | 'salaryMax', string>> = {}
  if (salary === NOT_A_NUMBER) errors.salary = NOT_A_NUMBER
  if (salaryMax === NOT_A_NUMBER) errors.salaryMax = NOT_A_NUMBER
  if (Object.keys(errors).length > 0) return { ok: false, errors }

  const range = { salary: salary as number | null, salaryMax: salaryMax as number | null }
  const problem = salaryProblem(range)
  if (problem) return { ok: false, errors: { [problem.path]: problem.message } }
  return { ok: true, value: range }
}

// The server's limits and its (zod's) email pattern.
const MAX_NAME_LENGTH = 200
const MAX_EMAIL_LENGTH = 254
const EMAIL = /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/

export type RecruiterValidation =
  | { ok: true; value: RecruiterContact }
  | { ok: false; errors: Partial<Record<keyof RecruiterContact, string>> }

/** Validates the recruiter's name and email with the server's rules; both are optional. */
export function validateRecruiter(name: string, email: string): RecruiterValidation {
  const value = { recruiterName: name.trim(), recruiterEmail: email.trim() }
  const errors: Partial<Record<keyof RecruiterContact, string>> = {}
  if (value.recruiterName.length > MAX_NAME_LENGTH) errors.recruiterName = `Use ${MAX_NAME_LENGTH} characters or fewer.`
  const address = value.recruiterEmail
  if (address !== '' && (address.length > MAX_EMAIL_LENGTH || !EMAIL.test(address))) errors.recruiterEmail = 'Enter a valid email address.'
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value }
}

/** Validates one raw editor value and returns the normalised value to persist. The salary and the recruiter have their own rules, see above. */
export function validateField(field: Exclude<FieldKey, 'salary' | 'recruiter'>, raw: string | number | null): ValidationResult {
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
  /** The high end of a range; blank for a single value. */
  salaryMax: string
  status: Status
  foundAt: string
  recruiterName: string
  recruiterEmail: string
  notes: string
  dateApplied: string
  url: string
}

/** A field of the add / edit form: every column (the recruiter's two apart), and the job link. */
export type DraftKey = keyof DraftInput

export interface DraftValidation {
  draft: ApplicationDraft | null
  errors: Partial<Record<DraftKey, string>>
  firstInvalid: DraftKey | null
}

export function validateDraft(input: DraftInput): DraftValidation {
  const errors: Partial<Record<DraftKey, string>> = {}
  const values: Partial<Record<FieldKey, FieldValue>> = {}

  for (const field of FIELDS) {
    if (field === 'salary' || field === 'recruiter') continue
    const result = validateField(field, input[field])
    if (result.ok) values[field] = result.value
    else errors[field] = result.message
  }

  const salary = validateSalaryRange(input.salary, input.salaryMax)
  if (salary.ok) values.salary = salary.value
  else Object.assign(errors, salary.errors)

  const recruiter = validateRecruiter(input.recruiterName, input.recruiterEmail)
  if (!recruiter.ok) Object.assign(errors, recruiter.errors)

  const link = validateLink(input.url)
  if (!link.ok) errors.url = link.message

  // The maximum sits right after the salary on screen, so it is checked in that order.
  const order: DraftKey[] = ['role', 'company', 'salary', 'salaryMax', 'status', 'foundAt', 'recruiterName', 'recruiterEmail', 'notes', 'dateApplied', 'url']
  const firstInvalid = order.find((field) => errors[field]) ?? null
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
      ...(values.salary as SalaryRange),
      foundAt: values.foundAt as string,
      ...(recruiter.ok ? recruiter.value : {}),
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
