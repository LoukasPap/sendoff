import { useCallback, useEffect, useState } from 'react'
import { api } from '../../api'
import { DEFAULT_BOARD_SETTINGS, type BoardSettings } from '../../domain/boardSettings'

export interface BoardSettingsStore {
  settings: BoardSettings
  /** Saves the settings and applies them once saved. Rejects with an ApiError when saving fails. */
  save: (next: BoardSettings, attempt?: number) => Promise<void>
}

/**
 * The board settings, loaded once. Until they arrive, or if loading fails, the board uses the
 * defaults: a hidden column showing is better than an empty board.
 */
export function useBoardSettings(): BoardSettingsStore {
  const [settings, setSettings] = useState(DEFAULT_BOARD_SETTINGS)

  useEffect(() => {
    let cancelled = false
    api.getSettings().then(
      (loaded) => {
        if (!cancelled) setSettings(loaded)
      },
      () => {
        // Keep the defaults. Saving from the dialog still works, and reports its own failure.
      },
    )
    return () => {
      cancelled = true
    }
  }, [])

  const save = useCallback(async (next: BoardSettings, attempt = 1) => {
    setSettings(await api.saveSettings(next, attempt))
  }, [])

  return { settings, save }
}
