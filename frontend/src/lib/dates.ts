// Date-only helpers. Dates are `YYYY-MM-DD` strings and are never converted
// through a timezone: arithmetic goes through UTC purely as a calendar.

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3))

export interface YMD {
  y: number
  m: number
  d: number
}

const pad = (n: number, len = 2) => String(n).padStart(len, '0')

export function toISO(y: number, m: number, d: number): string {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`
}

export function parseISO(iso: string): YMD | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return null
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  const probe = new Date(Date.UTC(y, m - 1, d))
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null
  return { y, m, d }
}

export function isValidISODate(iso: string): boolean {
  return parseISO(iso) !== null
}

export function todayISO(): string {
  const now = new Date()
  return toISO(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

/** "Oct 27, 2026", or an em dash when blank. */
export function formatDate(iso: string | null): string {
  const parsed = iso ? parseISO(iso) : null
  return parsed ? `${MONTHS_SHORT[parsed.m - 1]} ${parsed.d}, ${parsed.y}` : '—'
}

/** "Oct 27", for tight spaces. */
export function formatShortDate(iso: string): string {
  const parsed = parseISO(iso)
  return parsed ? `${MONTHS_SHORT[parsed.m - 1]} ${parsed.d}` : iso
}

/** "October 27, 2026", for accessible labels. */
export function formatLongDate(iso: string): string {
  const parsed = parseISO(iso)
  return parsed ? `${MONTHS[parsed.m - 1]} ${parsed.d}, ${parsed.y}` : iso
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayMondayFirst(y: number, m: number, d: number): number {
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
}

export function addDays(iso: string, days: number): string {
  const p = parseISO(iso)
  if (!p) return iso
  const next = new Date(Date.UTC(p.y, p.m - 1, p.d + days))
  return toISO(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate())
}

/** Shifts by whole months, clamping the day to the target month's length. */
export function addMonths(iso: string, months: number): string {
  const p = parseISO(iso)
  if (!p) return iso
  const index = p.y * 12 + (p.m - 1) + months
  const y = Math.floor(index / 12)
  const m = (index % 12) + 1
  return toISO(y, m, Math.min(p.d, daysInMonth(y, m)))
}
