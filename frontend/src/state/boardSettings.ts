import { useCallback, useState } from 'react'
import { HIDEABLE_FIELDS, type HideableField } from '../domain/types'

/** How the board looks in this browser. Kept per browser, not per account. */
export interface BoardSettings {
  /** Columns the user hid. Desktop and tablet only: the mobile cards show role and company. */
  hidden: HideableField[]
  /** Warn about an open application once its status hasn't changed for this many days. */
  staleDays: number
}

export const STALE_DAYS_MIN = 1
export const STALE_DAYS_MAX = 365
export const DEFAULT_BOARD_SETTINGS: BoardSettings = { hidden: [], staleDays: 14 }

const STORAGE_KEY = 'sendoff.board'

export const isStaleDays = (value: number) => Number.isInteger(value) && value >= STALE_DAYS_MIN && value <= STALE_DAYS_MAX

/** What is stored, with anything unknown or out of range replaced by the default. */
function read(): BoardSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<BoardSettings>
    return {
      hidden: Array.isArray(raw.hidden) ? HIDEABLE_FIELDS.filter((field) => raw.hidden!.includes(field)) : DEFAULT_BOARD_SETTINGS.hidden,
      staleDays: typeof raw.staleDays === 'number' && isStaleDays(raw.staleDays) ? raw.staleDays : DEFAULT_BOARD_SETTINGS.staleDays,
    }
  } catch {
    return DEFAULT_BOARD_SETTINGS
  }
}

/** The board settings and a setter that also saves them. Storage that fails only loses the saving. */
export function useBoardSettings(): [BoardSettings, (next: BoardSettings) => void] {
  const [settings, setSettings] = useState(read)
  const update = useCallback((next: BoardSettings) => {
    setSettings(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Private mode or full storage: the change still applies until the page reloads.
    }
  }, [])
  return [settings, update]
}
