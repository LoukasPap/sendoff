import { HIDEABLE_FIELDS, type HideableField } from './types'

/** How the board looks. Saved to the account when signed in, otherwise in this browser. */
export interface BoardSettings {
  /** Columns the user hid. Desktop and tablet only: the mobile cards show role and company. */
  hidden: HideableField[]
  /** Warn about an open application once its status hasn't changed for this many days. */
  staleDays: number
}

export const STALE_DAYS_MIN = 1
export const STALE_DAYS_MAX = 365
export const DEFAULT_BOARD_SETTINGS: BoardSettings = { hidden: [], staleDays: 14 }

export const isStaleDays = (value: number) => Number.isInteger(value) && value >= STALE_DAYS_MIN && value <= STALE_DAYS_MAX

/** Settings from storage or the server, with anything unknown or out of range replaced by the default. */
export function parseBoardSettings(raw: unknown): BoardSettings {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof BoardSettings, unknown>>
  const hidden = value.hidden
  return {
    hidden: Array.isArray(hidden) ? HIDEABLE_FIELDS.filter((field) => hidden.includes(field)) : DEFAULT_BOARD_SETTINGS.hidden,
    staleDays:
      typeof value.staleDays === 'number' && isStaleDays(value.staleDays) ? value.staleDays : DEFAULT_BOARD_SETTINGS.staleDays,
  }
}
