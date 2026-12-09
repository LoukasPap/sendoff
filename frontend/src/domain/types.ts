export const STATUSES = ['Applied', 'Interview', 'Offer', 'Negotiation', 'Rejected', 'Accepted'] as const
export type Status = (typeof STATUSES)[number]

/** Statuses that end a history: no step can come after them. */
export const FINAL_STATUSES: readonly Status[] = ['Accepted', 'Rejected']

/** Once there is an Offer, the steps after it can only be these (the server's rule). */
export const AFTER_OFFER: readonly Status[] = ['Offer', 'Negotiation', 'Accepted']

/** Statuses that can't come twice in a row (the server's rule). */
export const NO_REPEAT: readonly Status[] = ['Offer', 'Negotiation']

/** The most steps one history may have (the server's limit). */
export const MAX_STEPS = 20

/** One step of an application's status history. See docs/status-history.md. */
export interface StatusStep {
  /** Stable. Steps added in the browser get a temporary `new-` id until saved. */
  id: string
  status: Status
  /** Date only, `YYYY-MM-DD`, or null when not provided. */
  date: string | null
}

export const FIELDS = ['role', 'company', 'salary', 'status', 'foundAt', 'notes', 'dateApplied'] as const
export type FieldKey = (typeof FIELDS)[number]

export const FIELD_LABELS: Record<FieldKey, string> = {
  role: 'Role',
  company: 'Company',
  salary: 'Salary',
  status: 'Status',
  foundAt: 'Found at',
  notes: 'Notes',
  dateApplied: 'Date applied',
}

/**
 * Columns that keep their width: they hold a badge, a date or a salary range that mustn't wrap.
 * The others (role, company, found at, notes) share what is left of the table's width.
 */
export const COLUMN_WIDTHS: Partial<Record<FieldKey, number>> = {
  salary: 158, // wide enough for a range such as "€170,000 – 190,000"
  status: 148,
  dateApplied: 124,
}

/** The share of the table's width taken by each flexible column. Notes takes the rest. */
export const COLUMN_SHARES: Partial<Record<FieldKey, number>> = {
  role: 17,
  company: 11,
  foundAt: 10,
}

/** Width of the trailing row-actions column (the stale warning and the ⋮ button). */
export const ACTION_COLUMN_WIDTH = 80

/** The columns the board settings can hide. The rest are always shown. */
export const HIDEABLE_FIELDS = ['foundAt', 'notes', 'dateApplied'] as const satisfies readonly FieldKey[]
export type HideableField = (typeof HIDEABLE_FIELDS)[number]

export interface Application {
  id: string
  role: string
  company: string
  /** Annual EUR amount (the low end of a range), or null when not provided. */
  salary: number | null
  /** The high end of a range. Null means `salary` is a single value; needs a `salary`. */
  salaryMax: number | null
  foundAt: string
  notes: string
  /** The job posting. Missing or empty when none was added. */
  url?: string
  /** Oldest first. The first step is Applied; there is always at least one. */
  statusHistory: StatusStep[]
  /** Derived from `statusHistory`: the last step's status. Never sent to the API. */
  status: Status
  /** Derived from `statusHistory`: the first step's date. Never sent to the API. */
  dateApplied: string | null
  /** Archived records are hidden from the table. Independent of `status`. */
  archived: boolean
}

/** What the API takes to create or change an application. */
export type ApplicationDraft = Omit<Application, 'id' | 'archived' | 'status' | 'dateApplied'>

/** The salary column holds both ends together, so it is saved as one value. */
export interface SalaryRange {
  salary: number | null
  salaryMax: number | null
}

export type FieldValue = string | number | null | SalaryRange

export type StatusFilter = 'All' | Status
export const STATUS_FILTERS: readonly StatusFilter[] = ['All', ...STATUSES]

export type SortDirection = 'asc' | 'desc'

/** `order` without the hidden columns. */
export function visibleFields(hidden: readonly HideableField[], order: readonly FieldKey[] = FIELDS): FieldKey[] {
  return order.filter((field) => !(hidden as readonly FieldKey[]).includes(field))
}
