import { Fragment, useCallback, useRef, useState } from 'react'
import { cellKey, cellSelector, focusWhenReady } from '../lib/focus'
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
import { StatusHistoryPanel, StatusHistoryTrigger } from './StatusHistoryPanel'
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

/**
 * An opened status history; `n` counts openings so a reopened history starts fresh.
 * `editApplied` opens it with the Applied step's date ready to change.
 */
interface HistoryView {
  id: string
  n: number
  editApplied?: boolean
}

/** What to open after the history is closed or switched: an application's id, or nothing. */
interface HistoryTarget {
  next: string | null
  editApplied?: boolean
}

const ignoreDirty = () => {}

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
  const [historyOpen, setHistoryOpen] = useState<HistoryView | null>(null)
  /** The history playing its closing animation, kept on screen until it ends. */
  const [historyClosing, setHistoryClosing] = useState<HistoryView | null>(null)
  const historyOpens = useRef(0)
  const historyOpenId = historyOpen?.id ?? null
  /** Set while unsaved history changes would be lost: `next` is the row to open after. */
  const [discarding, setDiscarding] = useState<HistoryTarget | null>(null)
  const historyDirty = useRef(false)
  const trackHistoryDirty = useCallback((dirty: boolean) => {
    historyDirty.current = dirty
  }, [])
  const { loadState, items, pending, rowBusy } = store

  function focusCell(id: string, field: FieldKey) {
    focusWhenReady(cellSelector(id, field))
  }

  function showHistory({ next, editApplied = false }: HistoryTarget) {
    const previous = historyOpen
    historyDirty.current = false
    const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setHistoryClosing(previous && animate ? previous : null)
    if (next) {
      historyOpens.current += 1
      setHistoryOpen({ id: next, n: historyOpens.current, editApplied })
      if (editApplied) focusWhenReady(`#history-${next} [data-step-date]`)
    } else {
      setHistoryOpen(null)
    }
    if (next === null && previous) focusCell(previous.id, 'status')
  }

  /** Opens, switches or closes the history, asking first when that would lose changes. */
  function requestHistory(target: HistoryTarget) {
    if (historyOpenId && historyDirty.current) setDiscarding(target)
    else showHistory(target)
  }

  /** From the "Date applied" cell: the history, with the Applied step's date ready to change. */
  function editDateApplied(app: Application) {
    setEditing(null)
    if (historyOpenId === app.id) focusWhenReady(`#history-${app.id} [data-step-edit]`)
    else requestHistory({ next: app.id, editApplied: true })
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
      <Fragment key={app.id}>
      <tr className={`${styles.row} ${rowBusy[app.id] ? styles.busy : ''}`} aria-busy={rowBusy[app.id] ? true : undefined}>
        {FIELDS.map((field) =>
          field === 'status' ? (
            <td key={field} className={styles.statusCell}>
              <StatusHistoryTrigger
                app={app}
                expanded={historyOpenId === app.id}
                controls={`history-${app.id}`}
                dataAttr={{ 'data-cell': cellKey(app.id, field) }}
                onToggle={() => {
                  setEditing(null)
                  requestHistory({ next: historyOpenId === app.id ? null : app.id })
                }}
              />
            </td>
          ) : (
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
            onOpenHistory={() => editDateApplied(app)}
          />
          ),
        )}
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
      {[historyOpen, historyClosing].map((view) => {
        if (view?.id !== app.id) return null
        const closing = view !== historyOpen
        return (
          <tr key={view.n} className={styles.historyRow}>
            <td colSpan={FIELDS.length + 1}>
              <StatusHistoryPanel
                id={closing ? `history-closing-${app.id}` : `history-${app.id}`}
                app={app}
                closing={closing}
                editApplied={view.editApplied}
                onClosed={() => setHistoryClosing((current) => (current === view ? null : current))}
                onSave={(steps, attempt) => store.saveHistory(app.id, steps, attempt)}
                onSaved={() => showHistory({ next: null })}
                onRequestClose={() => requestHistory({ next: null })}
                onDirtyChange={closing ? ignoreDirty : trackHistoryDirty}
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
      {discarding && (
        <ConfirmDialog
          title="Discard status changes?"
          message="The changes to this status history haven’t been saved."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          destructive
          onConfirm={() => {
            const target = discarding
            setDiscarding(null)
            showHistory(target)
          }}
          onCancel={() => {
            setDiscarding(null)
            focusWhenReady(`#history-${historyOpenId} button`)
          }}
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
