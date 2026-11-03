export const STATUSES = ['Applied', 'Interview', 'Rejected', 'Offer'] as const
export type Status = (typeof STATUSES)[number]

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

/** Column widths from the design, used as proportions. */
export const COLUMN_WIDTHS: Record<FieldKey, number> = {
  role: 250,
  company: 166,
  salary: 136,
  status: 156,
  foundAt: 152,
  notes: 320,
  dateApplied: 132,
}

/** Width of the trailing row-actions column (the ⋮ button). */
export const ACTION_COLUMN_WIDTH = 56

export interface Application {
  id: string
  role: string
  company: string
  /** Annual EUR amount, or null when not provided. */
  salary: number | null
  status: Status
  foundAt: string
  notes: string
  /** Date only, `YYYY-MM-DD`, or null when not provided. */
  dateApplied: string | null
  /** Archived records are hidden from the table. Independent of `status`. */
  archived: boolean
}

export type ApplicationDraft = Omit<Application, 'id' | 'archived'>

export type FieldValue = string | number | null

export type StatusFilter = 'All' | Status
export const STATUS_FILTERS: readonly StatusFilter[] = ['All', ...STATUSES]

export type SortDirection = 'asc' | 'desc'
