import { useId } from 'react'
import { pluralise } from '../../lib/format'
import { FIELD_LABELS, visibleFields } from '../../domain/types'
import { Icon } from '../../ui/Icon'
import { ApplicationForm } from './ApplicationForm'
import type { ApplicationsListProps } from './ApplicationsTable'
import { AutofillRows } from './AutofillRows'
import table from './ApplicationsTable.module.css'
import { RowDialogs, RowHistory } from './RowExtras'
import styles from './StackedApplications.module.css'
import { StackedRow } from './StackedRow'
import { EmptyState, LoadError, LoadingBlock, NoResults } from './TableStates'
import { STACKED_ORDER, useRowControls } from './useRowControls'

/**
 * Tablet: one list item per application, with the add form as a card above the list, or in place
 * of the autofill row it reviews. Fields are edited in place and the status history opens under
 * the row, as on desktop.
 */
export function StackedApplications({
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
  const fields = visibleFields(board.hidden, STACKED_ORDER)
  const controls = useRowControls(store, panelId, onNotice, { order: fields, staleDays: board.staleDays })
  const draftTitleId = useId()
  const { loadState, items } = store
  const sortLabel = sortDirection === 'desc' ? 'newest first' : 'oldest first'

  let body
  if (loadState === 'loading') {
    body = <LoadingBlock />
  } else if (loadState === 'error') {
    body = <LoadError layout="block" onRetry={store.reload} />
  } else if (items.length === 0) {
    // The add form is a card above the list, so the list stays empty while it is open.
    body = draftOpen || autofill.rows.length > 0 ? null : <EmptyState layout="block" onAdd={onAdd} />
  } else if (rows.length === 0) {
    body = <NoResults layout="block" query={query} status={statusFilter} onClear={onClearFilters} />
  } else {
    body = (
      <ul className={styles.list}>
        {rows.map((app) => (
          <StackedRow key={app.id} {...controls.rowProps(app)} movedTo={moved.get(app.id)}>
            <RowHistory app={app} controls={controls} layout="block" onSave={(steps, attempt) => store.saveHistory(app.id, steps, attempt)} />
          </StackedRow>
        ))}
      </ul>
    )
  }

  const total = items.length
  const footer =
    loadState !== 'ready' || total === 0
      ? null
      : rows.length === total
        ? `Showing all ${pluralise(total, 'application')}`
        : `Showing ${rows.length} of ${pluralise(total, 'application')}`

  const reviewing = draftOpen && autofill.rows.some((row) => row.id === autofill.reviewingId)
  const draftCard = draftOpen ? (
    <ApplicationForm layout="card" prefill={prefill} onCreate={store.createApplication} onDone={(created) => created && onDraftCreated(created)} onCancel={onDraftCancel}>
      {({ fields, actions, requestCancel }) => (
        <section
          className={`${styles.draftCard} ${reviewing ? styles.inList : ''}`}
          aria-labelledby={draftTitleId}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return
            event.preventDefault()
            requestCancel()
          }}
        >
          <div className={styles.draftIntro}>
            <h2 id={draftTitleId} className={styles.draftTitle}>
              {prefill ? 'Review application' : 'New application'}
            </h2>
            <p className={styles.draftHint}>Role and company are required.</p>
          </div>
          {fields}
          {actions}
        </section>
      )}
    </ApplicationForm>
  ) : null

  return (
    <>
      {!reviewing && draftCard}
      <div className={table.card}>
        <div
          id={panelId}
          className={styles.panel}
          role="tabpanel"
          aria-labelledby={labelledBy}
          aria-busy={loadState === 'loading' || undefined}
          tabIndex={0}
        >
          {loadState !== 'error' && (
            <div className={styles.head}>
              <span className={styles.identity}>Role / Company</span>
              <span className={styles.statusField}>Status</span>
              <span className={styles.salaryField}>Salary</span>
              {fields.includes('dateApplied') && (
                <span className={styles.dateField}>
                  <button type="button" className={table.sortButton} onClick={onToggleSort} aria-label={`Date applied, sorted ${sortLabel}. Reverse the order`}>
                    {FIELD_LABELS.dateApplied}
                    <Icon name="sort-down" className={sortDirection === 'asc' ? table.asc : undefined} />
                  </button>
                </span>
              )}
              <span className={styles.actions} />
            </div>
          )}
          <AutofillRows layout="block" {...autofill} reviewForm={reviewing ? draftCard : undefined} />
          {body}
        </div>
        {footer && (
          <div className={table.footer}>
            <p>{footer}</p>
            <p className={table.hint}>Select any field to edit</p>
          </div>
        )}
        <RowDialogs controls={controls} />
      </div>
    </>
  )
}
