import { useState } from 'react'
import { formatShortDate, todayISO } from '../../lib/dates'
import { focusWhenReady, viewSelector } from '../../lib/focus'
import { describe, pluralise } from '../../lib/format'
import { useAnnounce } from '../../state/announcer'
import { hasDate, staleFor } from '../../domain/statusHistory'
import type { Application } from '../../domain/types'
import { StatusBadge } from '../status-history/StatusBadge'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { Icon } from '../../ui/Icon'
import { ApplicationDetailsDrawer } from './ApplicationDetailsDrawer'
import { ApplicationFormDrawer } from './ApplicationFormDrawer'
import type { ApplicationsListProps } from './ApplicationsTable'
import { AutofillRows } from './AutofillRows'
import styles from './MobileApplications.module.css'
import { MovedNote } from './MovedNote'
import movedStyles from './MovedNote.module.css'
import { StaleMark } from './StaleWarning'
import { EmptyState, LoadError, LoadingBlock, NoResults } from './TableStates'

/** The current status as its coloured tag, with the date it happened ("Oct 30"). */
function StatusLine({ app }: { app: Application }) {
  const last = app.statusHistory[app.statusHistory.length - 1]
  return (
    <span className={styles.meta}>
      <StatusBadge status={last.status} />
      {hasDate(last.status) && (
        <span className={styles.metaDate}>{last.date ? formatShortDate(last.date) : 'Date needed'}</span>
      )}
    </span>
  )
}

interface Viewing {
  id: string
  mode: 'view' | 'edit'
}

/**
 * Mobile layout of the list: role and company only, with a View button that opens the full
 * record in a bottom drawer. Editing happens in a second drawer that saves every field at once.
 */
export function MobileApplications({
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
  const announce = useAnnounce()
  const today = todayISO()
  const staleOf = (app: Application) => staleFor(app.statusHistory, board.staleDays, today)
  const [viewing, setViewing] = useState<Viewing | null>(null)
  // The details drawer can shrink to a preview; opening any record brings it back to full size.
  const [peeked, setPeeked] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Application | null>(null)
  const { loadState, items, rowBusy } = store
  const current = viewing ? items.find((app) => app.id === viewing.id) : undefined

  function open(app: Application) {
    if (viewing?.id !== app.id) setActionError(null)
    setViewing({ id: app.id, mode: 'view' })
    setPeeked(false)
  }

  function close(app: Application) {
    setViewing(null)
    setPeeked(false)
    setActionError(null)
    focusWhenReady(viewSelector(app.id))
  }

  async function runAction(app: Application, action: 'archive' | 'delete') {
    setActionError(null)
    const name = describe(app)
    const ok = action === 'archive' ? await store.archiveApplication(app.id) : await store.deleteApplication(app.id)
    if (ok) {
      setViewing(null)
      setPeeked(false)
      const message = action === 'archive' ? `Archived ${name}.` : `Deleted ${name}.`
      onNotice({ kind: 'success', message })
      announce(message)
      focusWhenReady(`#${panelId}`)
    } else {
      // The drawer stays open on the record, so the error is shown there rather than behind it.
      const message = `Couldn’t ${action} ${name}. The application hasn’t changed. Try again.`
      setActionError(message)
      announce(message, 'assertive')
      focusWhenReady(`[data-drawer-action="${action}"]`)
    }
  }

  let content
  if (loadState === 'loading') {
    content = <LoadingBlock />
  } else if (loadState === 'error') {
    content = <LoadError layout="block" onRetry={store.reload} />
  } else if (items.length === 0) {
    content = autofill.rows.length > 0 ? null : (
      <EmptyState
        layout="block"
        onAdd={onAdd}
        body="Add your first application to keep roles, notes, and next steps together. Open any application to view and update its details."
      />
    )
  } else if (rows.length === 0) {
    content = <NoResults layout="block" query={query} status={statusFilter} onClear={onClearFilters} />
  } else {
    content = (
      <table className={styles.table}>
        <caption className="sr-only">Job applications. Open one to see and edit every detail.</caption>
        <colgroup>
          <col />
          <col className={styles.companyCol} />
          <col className={styles.actionCol} />
        </colgroup>
        <tbody>
          {rows.map((app) => {
            const stale = staleOf(app)
            const movedTo = moved.get(app.id)
            return (
              <tr
                key={app.id}
                className={`${rowBusy[app.id] ? styles.busy : ''} ${viewing?.id === app.id ? styles.current : ''} ${movedTo ? movedStyles.moved : ''}`}
                aria-busy={rowBusy[app.id] ? true : undefined}
                inert={movedTo !== undefined}
              >
                <th scope="row" className={styles.role}>
                  <span className={styles.roleLine}>
                    {stale !== null && <StaleMark days={stale} />}
                    <span className={styles.roleText}>{app.role}</span>
                  </span>
                  <StatusLine app={app} />
                </th>
                <td className={styles.company}>{app.company}</td>
                <td className={styles.action}>
                  <button
                    type="button"
                    className={styles.view}
                    aria-label={`View ${describe(app)}`}
                    aria-haspopup="dialog"
                    aria-current={viewing?.id === app.id ? true : undefined}
                    data-view={app.id}
                    onClick={() => open(app)}
                  >
                    <Icon name="eye" />
                  </button>
                  {movedTo && <MovedNote status={movedTo} />}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    )
  }

  const total = items.length
  const showHeader = loadState !== 'error'
  const footer =
    loadState !== 'ready' || total === 0 || rows.length === 0
      ? null
      : rows.length === total
        ? `Showing all ${pluralise(total, 'application')}`
        : `Showing ${rows.length} of ${pluralise(total, 'application')}`

  return (
    <div className={styles.wrap}>
      <div className={styles.guidance}>
        <p>{loadState === 'ready' && total === 0 ? 'Your opportunities will appear here' : 'View an application for full details'}</p>
        {loadState === 'ready' && rows.length > 1 && (
          <button
            type="button"
            className={styles.sort}
            onClick={onToggleSort}
            aria-label={`Sorted ${sortDirection === 'desc' ? 'newest' : 'oldest'} first by date applied. Show ${sortDirection === 'desc' ? 'oldest' : 'newest'} first`}
          >
            {sortDirection === 'desc' ? 'Newest first' : 'Oldest first'}
          </button>
        )}
      </div>

      <div
        id={panelId}
        className={styles.card}
        role="tabpanel"
        aria-labelledby={labelledBy}
        aria-busy={loadState === 'loading' || undefined}
        tabIndex={-1}
      >
        {showHeader && (
          <div className={styles.head} aria-hidden="true">
            <span className={styles.headRole}>Role</span>
            <span className={styles.headCompany}>Company</span>
            <span className={styles.headAction} />
          </div>
        )}
        <AutofillRows layout="block" {...autofill} />
        {content}
        {footer && <p className={styles.footer}>{footer}</p>}
      </div>

      {current && viewing?.mode === 'view' && (
        <ApplicationDetailsDrawer
          app={current}
          stale={staleOf(current)}
          busy={rowBusy[current.id]}
          error={actionError}
          onClose={() => close(current)}
          peeked={peeked}
          onPeekedChange={setPeeked}
          onEdit={() => {
            setActionError(null)
            setViewing({ id: current.id, mode: 'edit' })
          }}
          onArchive={() => {
            if (!rowBusy[current.id]) void runAction(current, 'archive')
          }}
          onDelete={() => {
            if (!rowBusy[current.id]) setDeleting(current)
          }}
        />
      )}

      {current && viewing?.mode === 'edit' && (
        <ApplicationFormDrawer
          app={current}
          onUpdate={(patch, attempt) => store.updateApplication(current.id, patch, attempt)}
          onCancel={() => {
            setViewing({ id: current.id, mode: 'view' })
            focusWhenReady('[data-drawer-action="edit"]')
          }}
          onDone={(saved) => {
            setViewing(null)
            if (saved) {
              const message = `Saved changes to ${describe(saved)}.`
              onNotice({ kind: 'success', message })
              announce(message)
            }
            focusWhenReady(viewSelector(current.id))
          }}
        />
      )}

      {draftOpen && (
        <ApplicationFormDrawer
          prefill={prefill}
          onCreate={store.createApplication}
          onDone={(created) => created && onDraftCreated(created)}
          onCancel={onDraftCancel}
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
            void runAction(target, 'delete')
          }}
          onCancel={() => {
            setDeleting(null)
            focusWhenReady('[data-drawer-action="delete"]')
          }}
        />
      )}
    </div>
  )
}
