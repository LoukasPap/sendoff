import type { SalaryPeriod } from '../domain/salary'
import type { Application, FieldKey, FieldValue, SalaryRange } from '../domain/types'
import { formatDate } from './dates'

const eur = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

/**
 * "€145,000", "€145,000 – 165,000" for a range, or an em dash when blank. The values are per year;
 * per month shows a twelfth of them, in whole euros.
 */
export function formatSalary(value: number | null, max: number | null = null, period: SalaryPeriod = 'year'): string {
  if (value === null) return '—'
  const amount = (yearly: number) => eur.format(period === 'month' ? Math.round(yearly / 12) : yearly)
  return max === null ? `€${amount(value)}` : `€${amount(value)} – ${amount(max)}`
}

/** The text shown for a field when the cell is at rest. */
export function displayValue(app: Application, field: FieldKey, period?: SalaryPeriod): string {
  switch (field) {
    case 'salary':
      return formatSalary(app.salary, app.salaryMax, period)
    case 'dateApplied':
      return formatDate(app.dateApplied)
    case 'foundAt':
    case 'notes':
      return app[field] || '—'
    default:
      return String(app[field])
  }
}

/** What one column holds. The salary column holds both ends of the range. */
export function fieldValue(app: Application, field: FieldKey): FieldValue {
  return field === 'salary' ? { salary: app.salary, salaryMax: app.salaryMax } : (app[field] as FieldValue)
}

/** The raw string an editor starts with. */
export function toInputValue(value: Exclude<FieldValue, SalaryRange> | undefined): string {
  return value === null || value === undefined ? '' : String(value)
}

/** "Product Designer at Notion", used to name editors and announcements. */
export function describe(app: Pick<Application, 'role' | 'company'>): string {
  return `${app.role} at ${app.company}`
}

export function sameValue(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    return a.salary === b.salary && a.salaryMax === b.salaryMax
  }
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
