import { useState } from 'react'
import type { Application, Status, StatusFilter } from '../../domain/types'

type Moved = ReadonlyMap<string, Status>

interface Tracked {
  items: Application[]
  status: StatusFilter
  query: string
  moved: Moved
}

/**
 * The applications whose status changed away from the status tab being viewed, with their new
 * status. They stay in the list, marked as moved, until the tab or the search changes.
 */
export function useMovedRows(items: Application[], status: StatusFilter, query: string): Moved {
  const [tracked, setTracked] = useState<Tracked>({ items, status, query, moved: new Map() })
  if (tracked.items === items && tracked.status === status && tracked.query === query) return tracked.moved

  // Worked out while rendering, from the previous items, so a moved row never disappears for a frame.
  const moved = new Map<string, Status>()
  if (status !== 'All' && tracked.status === status && tracked.query === query) {
    const before = new Map(tracked.items.map((app) => [app.id, app.status]))
    for (const app of items) {
      if (app.status === status) continue
      const was = before.get(app.id)
      if (tracked.moved.has(app.id) || (was === status && app.status !== was)) moved.set(app.id, app.status)
    }
  }
  setTracked({ items, status, query, moved })
  return moved
}
