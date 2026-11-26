import { Fragment, useState } from 'react'
import { focusWhenReady } from '../../lib/focus'
import { describe, pluralise } from '../../lib/format'
import { useAnnounce } from '../../state/announcer'
import { pendingKey, type ApplicationsStore } from './useApplications'
import {
  ACTION_COLUMN_WIDTH,
  COLUMN_WIDTHS,
  FIELDS,
  FIELD_LABELS,
  type Application,
  type SortDirection,
  type StatusFilter,
} from '../../domain/types'
import styles from './ApplicationsTable.module.css'
import { ApplicationRow } from './ApplicationRow'
import { DraftRow } from './DraftRow'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { Icon } from '../../ui/Icon'
import type { RowMenuAction } from './RowActions'
import { StatusHistoryPanel } from '../status-history/StatusHistoryPanel'
import { EmptyState, LoadError, LoadingRows, NoResults } from './TableStates'
import { useCellEditing } from './useCellEditing'
import { useHistoryView } from './useHistoryView'

/** Outcome of a row-level action, shown by the page as a dismissible banner. */
export interface RowNotice {
  kind: 'success' | 'error'
  message: string
  retry?: () => void
}

interface ApplicationsTableProps {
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

const ignoreDirty = () => {}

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
}: ApplicationsTableProps) {
  const announce = useAnnounce()
  const editing = useCellEditing(store)
  const history = useHistoryView()
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Application | null>(null)
  const { loadState, items, pending, rowBusy } = store

  async function runRowAction(app: Application, action: RowMenuAction) {
    editing.stop()
    const name = describe(app)
    const ok = action === 'archive' ? await store.archiveApplication(app.id) : await store.deleteApplication(app.id)
    if (ok) {
      const message = action === 'archive' ? `Archived ${name}.` : `Deleted ${name}.`
      onNotice({ kind: 'success', message })
      announce(message)
      focusWhenReady(`#${panelId}`)
    } else {
      const verb = action === 'archive' ? 'archive' : 'delete'
      const message = `Couldn’t ${verb} ${name}. The application hasn’t changed.`
      onNotice({ kind: 'error', message, retry: () => void runRowAction(app, action) })
      announce(message, 'assertive')
      focusWhenReady(`[data-row-actions="${app.id}"]`)
    }
  }

  function chooseRowAction(app: Application, action: RowMenuAction) {
    if (action === 'delete') setDeleting(app)
    else void runRowAction(app, 'archive')
  }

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
        <ApplicationRow
          app={app}
          busy={Boolean(rowBusy[app.id])}
          editingField={FIELDS.find((field) => editing.isEditing(app.id, field)) ?? null}
          pendingFor={(field) => pending[pendingKey(app.id, field)]}
          historyOpen={history.openId === app.id}
          menuOpen={menuOpenId === app.id}
          onToggleHistory={() => {
            editing.stop()
            history.toggle(app.id)
          }}
          onStartEdit={(field) => editing.start(app.id, field)}
          onCommit={(field, value, via) => void editing.commit(app, field, value, via)}
          onCancel={(field, restoreFocus) => editing.cancel(app, field, restoreFocus)}
          onRetry={(field) => void editing.retry(app, field)}
          onDiscard={(field) => editing.discard(app, field)}
          onEditDateApplied={() => {
            editing.stop()
            history.editDateApplied(app.id)
          }}
          onOpenMenu={() => {
            editing.stop()
            setMenuOpenId(app.id)
          }}
          onCloseMenu={() => setMenuOpenId((current) => (current === app.id ? null : current))}
          onSelectAction={(action) => chooseRowAction(app, action)}
        />
        {[history.open, history.closing].map((view) => {
          if (view?.id !== app.id) return null
          const closing = view !== history.open
          return (
            <tr key={view.n} className={styles.historyRow}>
              <td colSpan={FIELDS.length + 1}>
                <StatusHistoryPanel
                  id={closing ? `history-closing-${app.id}` : `history-${app.id}`}
                  app={app}
                  closing={closing}
                  editApplied={view.editApplied}
                  onClosed={() => history.finishClosing(view)}
                  onSave={(steps, attempt) => store.saveHistory(app.id, steps, attempt)}
                  onSaved={() => history.show({ next: null })}
                  onRequestClose={history.close}
                  onDirtyChange={closing ? ignoreDirty : history.trackDirty}
                />
              </td>
            </tr>
          )
        })}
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
      {history.discarding && (
        <ConfirmDialog
          title="Discard status changes?"
          message="The changes to this status history haven’t been saved."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          destructive
          onConfirm={history.confirmDiscard}
          onCancel={history.keepEditing}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this application?"
          message={`${describe(deleting)} will be permanently removed, including its notes. This can’t be undone.`}
          confirmLabel="Delete"
          cancelLabel="Cancel"
          destructive
          onConfirm={() => {
            const target = deleting
            setDeleting(null)
            void runRowAction(target, 'delete')
          }}
          onCancel={() => {
            const target = deleting
            setDeleting(null)
            focusWhenReady(`[data-row-actions="${target.id}"]`)
          }}
        />
      )}
    </div>
  )
}
