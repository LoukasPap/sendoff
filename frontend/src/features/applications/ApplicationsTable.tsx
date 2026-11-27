import { Fragment } from 'react'
import { pluralise } from '../../lib/format'
import {
  ACTION_COLUMN_WIDTH,
  COLUMN_WIDTHS,
  FIELDS,
  FIELD_LABELS,
  type Application,
  type SortDirection,
  type StatusFilter,
} from '../../domain/types'
import { Icon } from '../../ui/Icon'
import styles from './ApplicationsTable.module.css'
import { ApplicationRow } from './ApplicationRow'
import { DraftRow } from './DraftRow'
import { RowDialogs, RowHistory } from './RowExtras'
import { EmptyState, LoadError, LoadingRows, NoResults } from './TableStates'
import type { ApplicationsStore } from './useApplications'
import { useRowControls, type RowNotice } from './useRowControls'

export interface ApplicationsListProps {
  store: ApplicationsStore
  rows: Application[]
  query: string
  statusFilter: StatusFilter
  sortDirection: SortDirection
  onToggleSort: () => void
  draftOpen: boolean
  onAdd: () => void
  onDraftCancel: () => void
  onDraftCreated: (created: Application) => void
  onClearFilters: () => void
  onNotice: (notice: RowNotice) => void
  panelId: string
  labelledBy: string
}

/** Desktop: every field in its own column, each cell edited in place. */
export function ApplicationsTable({
  store,
  rows,
  query,
  statusFilter,
  sortDirection,
  onToggleSort,
  draftOpen,
  onAdd,
  onDraftCancel,
  onDraftCreated,
  onClearFilters,
  onNotice,
  panelId,
  labelledBy,
}: ApplicationsListProps) {
  const controls = useRowControls(store, panelId, onNotice)
  const { loadState, items } = store

  const ariaSort = sortDirection === 'desc' ? 'descending' : 'ascending'
  const sortLabel = sortDirection === 'desc' ? 'newest first' : 'oldest first'

  let body
  if (loadState === 'loading') {
    body = <LoadingRows />
  } else if (loadState === 'error') {
    body = <LoadError onRetry={store.reload} />
  } else if (items.length === 0 && !draftOpen) {
    body = <EmptyState onAdd={onAdd} />
  } else if (rows.length === 0 && items.length > 0) {
    body = <NoResults query={query} status={statusFilter} onClear={onClearFilters} />
  } else {
    body = rows.map((app) => (
      <Fragment key={app.id}>
        <ApplicationRow {...controls.rowProps(app)} />
        <RowHistory app={app} controls={controls} layout="row" onSave={(steps, attempt) => store.saveHistory(app.id, steps, attempt)} />
      </Fragment>
    ))
  }

  const total = items.length
  const footer =
    loadState !== 'ready' || total === 0
      ? null
      : rows.length === total
        ? `Showing all ${pluralise(total, 'application')}`
        : `Showing ${rows.length} of ${pluralise(total, 'application')}`

  return (
    <div className={styles.card}>
      <div
        id={panelId}
        className={styles.scroller}
        role="tabpanel"
        aria-labelledby={labelledBy}
        aria-busy={loadState === 'loading' || undefined}
        tabIndex={0}
      >
        <table className={styles.table}>
          <caption className="sr-only">Job applications. Select a cell to edit it.</caption>
          <colgroup>
            {FIELDS.map((field) => (
              <col key={field} style={field === 'notes' ? undefined : { width: COLUMN_WIDTHS[field] }} />
            ))}
            <col style={{ width: ACTION_COLUMN_WIDTH }} />
          </colgroup>
          <thead>
            <tr>
              {FIELDS.map((field) => (
                <th key={field} scope="col" className={styles.th} aria-sort={field === 'dateApplied' ? ariaSort : undefined}>
                  {field === 'dateApplied' ? (
                    <button
                      type="button"
                      className={styles.sortButton}
                      onClick={onToggleSort}
                      aria-label={`Date applied, sorted ${sortLabel}. Reverse the order`}
                    >
                      {FIELD_LABELS[field]}
                      <Icon name="sort-down" className={sortDirection === 'asc' ? styles.asc : undefined} />
                    </button>
                  ) : (
                    FIELD_LABELS[field]
                  )}
                </th>
              ))}
              <th scope="col" className={styles.actionHead}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {draftOpen && <DraftRow onCreate={store.createApplication} onCreated={onDraftCreated} onCancel={onDraftCancel} />}
            {body}
          </tbody>
        </table>
      </div>
      <div className={styles.footer}>
        <p>{footer}</p>
        <p className={styles.hint}>
          <Icon name="pointer" />
          Click any cell to edit
        </p>
      </div>
      <RowDialogs controls={controls} />
    </div>
  )
}
