import type { Application, FieldKey, FieldValue } from '../domain/types'
import { formatDate } from './dates'

const eur = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

/** "€145,000", or an em dash when blank. */
export function formatSalary(value: number | null): string {
  return value === null ? '—' : `€${eur.format(value)}`
}

/** The text shown for a field when the cell is at rest. */
export function displayValue(app: Application, field: FieldKey): string {
  switch (field) {
    case 'salary':
      return formatSalary(app.salary)
    case 'dateApplied':
      return formatDate(app.dateApplied)
    case 'foundAt':
    case 'notes':
      return app[field] || '—'
    default:
      return String(app[field])
  }
}

/** The raw string an editor starts with. */
export function toInputValue(value: FieldValue | undefined): string {
  return value === null || value === undefined ? '' : String(value)
}

/** "Product Designer at Notion", used to name editors and announcements. */
export function describe(app: Pick<Application, 'role' | 'company'>): string {
  return `${app.role} at ${app.company}`
}

export function sameValue(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  const normalise = (v: FieldValue | undefined) => (v === undefined || v === null ? '' : v)
  return normalise(a) === normalise(b)
}

export function pluralise(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`
}

/** A short name for a link: its site, e.g. "notion.so" for https://www.notion.so/careers. */
export function linkLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}
