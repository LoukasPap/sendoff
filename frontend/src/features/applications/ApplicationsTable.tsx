import { Fragment, useRef, type RefObject } from 'react'
import { pluralise } from '../../lib/format'
import type { DraftPrefill } from '../../domain/autofill'
import {
  ACTION_COLUMN_WIDTH,
  COLUMN_SHARES,
  COLUMN_WIDTHS,
  FIELDS,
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
import { AutofillRows, type AutofillRowsActions } from './AutofillRows'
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
  /** The unsaved rows of Fill from link. */
  autofill: AutofillRowsActions
  /** The open new application form reviews one of them. */
  prefill?: DraftPrefill
}

/** The narrowest the Notes column gets; it takes whatever width the other columns leave. */
const NOTES_MIN_WIDTH = 130

/**
 * Columns with a set width keep it; role, company, found at and recruiter take a share of the
 * table, and Notes, while shown, has none so it takes the spare room. The table therefore fits the
 * window instead of scrolling; with every column shown, the narrowest desktop windows scroll it.
 */
function columnWidth(field: FieldKey, draftOpen: boolean) {
  const share = COLUMN_SHARES[field]
  if (share !== undefined) return { width: `${share}%` }
  return field === 'notes' ? undefined : { width: widthOf(field, draftOpen) }
}

/**
 * The salary column, while a new application is added, has room for the minimum and maximum inputs
 * (220px in the design). Notes gives up some of its room for it.
 */
const DRAFT_SALARY_WIDTH = 220

function widthOf(field: FieldKey, draftOpen: boolean) {
  return field === 'salary' && draftOpen ? DRAFT_SALARY_WIDTH : (COLUMN_WIDTHS[field] ?? 0)
}

/** Below this width the table scrolls sideways instead of squeezing its columns. */
function tableMinWidth(fields: readonly FieldKey[], draftOpen: boolean) {
  const notesMin = draftOpen ? NOTES_MIN_WIDTH - 30 : NOTES_MIN_WIDTH
  const fixed = fields.reduce(
    (sum, field) => sum + (field === 'notes' ? notesMin : widthOf(field, draftOpen)),
    ACTION_COLUMN_WIDTH,
  )
  const shares = fields.reduce((sum, field) => sum + (COLUMN_SHARES[field] ?? 0), 0)
  return Math.ceil(fixed / (1 - shares / 100))
}

/** A table too wide for the window scrolls sideways, header row and rows together. */
function scrollAlong(from: RefObject<HTMLDivElement | null>, to: RefObject<HTMLDivElement | null>) {
  if (from.current && to.current) to.current.scrollLeft = from.current.scrollLeft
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
  autofill,
  prefill,
}: ApplicationsListProps) {
  // A review shows every column, so nothing autofill found is saved unseen.
  const fields = prefill ? [...FIELDS] : visibleFields(board.hidden)
  const columns = fields.length + 1
  const controls = useRowControls(store, panelId, onNotice, { order: fields, staleDays: board.staleDays })
  const { loadState, items } = store
  const headRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)

  // A review takes the place of its autofill row; an empty new application opens at the top.
  const reviewing = draftOpen && autofill.rows.some((row) => row.id === autofill.reviewingId)
  const draftRow = draftOpen ? (
    <DraftRow fields={fields} prefill={prefill} onCreate={store.createApplication} onCreated={onDraftCreated} onCancel={onDraftCancel} />
  ) : null

  const ariaSort = sortDirection === 'desc' ? 'descending' : 'ascending'
  const sortLabel = sortDirection === 'desc' ? 'newest first' : 'oldest first'

  let body
  if (loadState === 'loading') {
    body = <LoadingRows columns={columns} />
  } else if (loadState === 'error') {
    body = <LoadError columns={columns} onRetry={store.reload} />
  } else if (items.length === 0 && !draftOpen) {
    body = autofill.rows.length === 0 ? <EmptyState columns={columns} onAdd={onAdd} /> : null
  } else if (rows.length === 0 && items.length > 0) {
    body = <NoResults columns={columns} query={query} status={statusFilter} onClear={onClearFilters} />
  } else {
    body = rows.map((app, index) => (
      <Fragment key={app.id}>
        <ApplicationRow {...controls.rowProps(app)} movedTo={moved.get(app.id)} striped={index % 2 === 1} />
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

  // The header row and the rows are two tables, so the scrollbar runs beside the rows alone in
  // every browser. They share these columns and this width to line up.
  const tableStyle = { minWidth: tableMinWidth(fields, draftOpen) }
  const cols = (
    <colgroup>
      {fields.map((field) => (
        <col key={field} style={columnWidth(field, draftOpen)} />
      ))}
      <col style={{ width: ACTION_COLUMN_WIDTH }} />
    </colgroup>
  )

  return (
    <div className={styles.card}>
      <div ref={headRef} className={styles.head} onScroll={() => scrollAlong(headRef, scrollerRef)}>
        {/* What is seen. Screen readers get the column headers from the table below. */}
        <table className={styles.table} style={tableStyle} role="presentation">
          {cols}
          <thead>
            <tr>
              {fields.map((field) => (
                <th key={field} className={styles.th}>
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
                    <span aria-hidden="true">{FIELD_LABELS[field]}</span>
                  )}
                </th>
              ))}
              <th className={styles.actionHead} />
            </tr>
          </thead>
        </table>
      </div>
      <div
        ref={scrollerRef}
        id={panelId}
        className={styles.scroller}
        role="tabpanel"
        aria-labelledby={labelledBy}
        aria-busy={loadState === 'loading' || undefined}
        tabIndex={0}
        onScroll={() => scrollAlong(scrollerRef, headRef)}
      >
        <table className={styles.table} style={tableStyle}>
          <caption className="sr-only">Job applications. Select a cell to edit it.</caption>
          {cols}
          <thead className={styles.spokenHead}>
            <tr>
              {fields.map((field) => (
                <th key={field} scope="col" aria-sort={field === 'dateApplied' ? ariaSort : undefined}>
                  <span className="sr-only">{FIELD_LABELS[field]}</span>
                </th>
              ))}
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {!reviewing && draftRow}
            <AutofillRows layout="row" columns={columns} {...autofill} reviewForm={reviewing ? draftRow : undefined} />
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
