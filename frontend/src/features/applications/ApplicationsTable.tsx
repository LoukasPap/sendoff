import { Fragment } from 'react'
import { pluralise } from '../../lib/format'
import {
  ACTION_COLUMN_WIDTH,
  COLUMN_WIDTHS,
  FIELD_LABELS,
  visibleFields,
  type Application,
  type FieldKey,
  type SortDirection,
  type Status,
  type StatusFilter,
} from '../../domain/types'
import type { BoardSettings } from '../../domain/boardSettings'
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
  /** Which columns show and when a row warns that its status hasn't changed. */
  board: BoardSettings
  /** Rows whose status changed away from the status tab, with their new status. */
  moved: ReadonlyMap<string, Status>
}

/** The narrowest the Notes column gets; it takes whatever width the other columns leave. */
const NOTES_MIN_WIDTH = 216

/**
 * Notes, while shown, has no set width so it takes the spare room. Without it every column has a
 * set width and the browser spreads the spare room over them in proportion.
 */
function columnWidth(field: FieldKey, draftOpen: boolean) {
  return field === 'notes' ? undefined : { width: widthOf(field, draftOpen) }
}

/** The salary column, while a new application is added, has room for the minimum and maximum inputs (220px in the design). */
const DRAFT_SALARY_WIDTH = 220

function widthOf(field: FieldKey, draftOpen: boolean) {
  return field === 'salary' && draftOpen ? DRAFT_SALARY_WIDTH : COLUMN_WIDTHS[field]
}

/** Below this width the table scrolls sideways instead of squeezing its columns. */
function tableMinWidth(fields: readonly FieldKey[], draftOpen: boolean) {
  return fields.reduce((sum, field) => sum + (field === 'notes' ? NOTES_MIN_WIDTH : widthOf(field, draftOpen)), ACTION_COLUMN_WIDTH)
}

/** Desktop: every shown field in its own column, each cell edited in place. */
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
  board,
  moved,
}: ApplicationsListProps) {
  const fields = visibleFields(board.hidden)
  const columns = fields.length + 1
  const controls = useRowControls(store, panelId, onNotice, { order: fields, staleDays: board.staleDays })
  const { loadState, items } = store

  const ariaSort = sortDirection === 'desc' ? 'descending' : 'ascending'
  const sortLabel = sortDirection === 'desc' ? 'newest first' : 'oldest first'

  let body
  if (loadState === 'loading') {
    body = <LoadingRows columns={columns} />
  } else if (loadState === 'error') {
    body = <LoadError columns={columns} onRetry={store.reload} />
  } else if (items.length === 0 && !draftOpen) {
    body = <EmptyState columns={columns} onAdd={onAdd} />
  } else if (rows.length === 0 && items.length > 0) {
    body = <NoResults columns={columns} query={query} status={statusFilter} onClear={onClearFilters} />
  } else {
    body = rows.map((app) => (
      <Fragment key={app.id}>
        <ApplicationRow {...controls.rowProps(app)} movedTo={moved.get(app.id)} />
        <RowHistory
          app={app}
          controls={controls}
          layout="row"
          columns={columns}
          onSave={(steps, attempt) => store.saveHistory(app.id, steps, attempt)}
        />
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
        <table className={styles.table} style={{ minWidth: tableMinWidth(fields, draftOpen) }}>
          <caption className="sr-only">Job applications. Select a cell to edit it.</caption>
          <colgroup>
            {fields.map((field) => (
              <col key={field} style={columnWidth(field, draftOpen)} />
            ))}
            <col style={{ width: ACTION_COLUMN_WIDTH }} />
          </colgroup>
          <thead>
            <tr>
              {fields.map((field) => (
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
            {draftOpen && <DraftRow fields={fields} onCreate={store.createApplication} onCreated={onDraftCreated} onCancel={onDraftCancel} />}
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
