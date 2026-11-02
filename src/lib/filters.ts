import type { Application, SortDirection, StatusFilter } from '../types'

export function matchesFilters(app: Application, query: string, status: StatusFilter): boolean {
  if (status !== 'All' && app.status !== status) return false
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return app.role.toLowerCase().includes(needle) || app.company.toLowerCase().includes(needle)
}

/** Sorts by date applied. Undated entries always sort last; ties keep their stored order. */
export function sortByDate(items: Application[], direction: SortDirection): Application[] {
  const factor = direction === 'desc' ? -1 : 1
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const da = a.item.dateApplied
      const db = b.item.dateApplied
      if (da === db) return a.index - b.index
      if (da === null) return 1
      if (db === null) return -1
      return (da < db ? -1 : 1) * factor
    })
    .map(({ item }) => item)
}
