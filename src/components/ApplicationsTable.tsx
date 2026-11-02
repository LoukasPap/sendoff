import { useState } from 'react'
import { cellSelector, focusWhenReady } from '../lib/focus'
import { describe, pluralise, sameValue } from '../lib/format'
import { useAnnounce } from '../state/announcer'
import { pendingKey, type ApplicationsStore } from '../state/useApplications'
import {
  ACTION_COLUMN_WIDTH,
  COLUMN_WIDTHS,
  FIELDS,
  FIELD_LABELS,
  type Application,
  type FieldKey,
  type FieldValue,
  type SortDirection,
  type StatusFilter,
} from '../types'
import styles from './ApplicationsTable.module.css'
import { DraftRow } from './DraftRow'
import { ConfirmDialog } from './ConfirmDialog'
import { EditableCell, type CommitVia } from './EditableCell'
import { Icon } from './Icon'
import { RowActions, type RowMenuAction } from './RowActions'
import { EmptyState, LoadError, LoadingRows, NoResults } from './TableStates'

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

interface EditTarget {
  id: string
  field: FieldKey
}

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
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Application | null>(null)
  const { loadState, items, pending, rowBusy } = store

  function focusCell(id: string, field: FieldKey) {
    focusWhenReady(cellSelector(id, field))
  }

  function cancel(app: Application, field: FieldKey, restoreFocus: boolean) {
    setEditing(null)
    if (restoreFocus) focusCell(app.id, field)
  }

  async function commit(app: Application, field: FieldKey, value: FieldValue, via: CommitVia) {
    setEditing(null)

    if (via === 'tab' || via === 'shift-tab') {
      const neighbour = FIELDS[FIELDS.indexOf(field) + (via === 'tab' ? 1 : -1)]
      focusCell(app.id, neighbour ?? field)
    } else if (via !== 'blur') {
      focusCell(app.id, field)
    }

    if (sameValue(value, app[field])) {
      // Back to the stored value: nothing to save, and a failed draft is no longer needed.
      if (pending[pendingKey(app.id, field)]) store.discardPending(app.id, field)
      return
    }

    const label = FIELD_LABELS[field]
    const ok = await store.saveField(app.id, field, value)
    announce(
      ok ? `${label} saved for ${describe(app)}.` : `Couldn’t save ${label.toLowerCase()} for ${describe(app)}. Retry or discard the change.`,
      ok ? 'polite' : 'assertive',
    )
  }

  async function retry(app: Application, field: FieldKey) {
    const edit = pending[pendingKey(app.id, field)]
    if (!edit) return
    const label = FIELD_LABELS[field]
    const ok = await store.saveField(app.id, field, edit.value)
    announce(
      ok ? `${label} saved for ${describe(app)}.` : `Still couldn’t save ${label.toLowerCase()} for ${describe(app)}.`,
      ok ? 'polite' : 'assertive',
    )
  }

  function discard(app: Application, field: FieldKey) {
    store.discardPending(app.id, field)
    announce(`${FIELD_LABELS[field]} change discarded for ${describe(app)}.`)
    focusCell(app.id, field)
  }

  async function runRowAction(app: Application, action: RowMenuAction) {
    setEditing(null)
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
      <tr key={app.id} className={`${styles.row} ${rowBusy[app.id] ? styles.busy : ''}`} aria-busy={rowBusy[app.id] ? true : undefined}>
        {FIELDS.map((field) => (
          <EditableCell
            key={field}
            app={app}
            field={field}
            editing={editing?.id === app.id && editing.field === field}
            pending={pending[pendingKey(app.id, field)]}
            onStartEdit={() => setEditing({ id: app.id, field })}
            onCommit={(value, via) => void commit(app, field, value, via)}
            onCancel={(restoreFocus) => cancel(app, field, restoreFocus)}
            onRetry={() => void retry(app, field)}
            onDiscard={() => discard(app, field)}
          />
        ))}
        <td className={styles.actionCell}>
          <RowActions
            label={describe(app)}
            open={menuOpenId === app.id}
            busy={Boolean(rowBusy[app.id])}
            dataAttr={{ 'data-row-actions': app.id }}
            onOpen={() => {
              setEditing(null)
              setMenuOpenId(app.id)
            }}
            onClose={() => setMenuOpenId((current) => (current === app.id ? null : current))}
            onSelect={(action) => chooseRowAction(app, action)}
          />
        </td>
      </tr>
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
