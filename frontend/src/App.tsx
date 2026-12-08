import { useEffect, useMemo, useRef, useState } from 'react'
import styles from './App.module.css'
import { ApplicationsTable } from './features/applications/ApplicationsTable'
import { AutofillPopover } from './features/applications/AutofillPopover'
import { MobileAddButton } from './features/applications/MobileAddButton'
import { useAutofill } from './features/applications/useAutofill'
import { useNewApplication } from './features/applications/useNewApplication'
import { MobileApplications } from './features/applications/MobileApplications'
import { StackedApplications } from './features/applications/StackedApplications'
import type { RowNotice } from './features/applications/useRowControls'
import { GuestImportDialog } from './shell/GuestImportDialog'
import { Header } from './shell/Header'
import { Icon } from './ui/Icon'
import { Toolbar } from './features/applications/Toolbar'
import { matchesFilters, sortByDate } from './domain/filters'
import { cellSelector, focusWhenReady, viewSelector } from './lib/focus'
import { describe, pluralise } from './lib/format'
import { tabId } from './lib/ids'
import { useAnnounce } from './state/announcer'
import { useViewport } from './state/viewport'
import { useBoardSettings } from './features/applications/useBoardSettings'
import { useMovedRows } from './features/applications/useMovedRows'
import { useApplications } from './features/applications/useApplications'
import { FIELD_LABELS, STATUS_FILTERS, type Application, type SortDirection, type StatusFilter } from './domain/types'

const PANEL_ID = 'applications-panel'

export default function App() {
  const store = useApplications()
  const announce = useAnnounce()
  const viewport = useViewport()
  const { settings: board, save: saveBoard } = useBoardSettings()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('All')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const autofill = useAutofill()
  const draft = useNewApplication(autofill)
  const [notice, setNotice] = useState<RowNotice | null>(null)

  const { items, loadState } = store

  const counts = useMemo(() => {
    const result = Object.fromEntries(STATUS_FILTERS.map((filter) => [filter, 0])) as Record<StatusFilter, number>
    for (const app of items) {
      if (!matchesFilters(app, query, 'All')) continue
      result.All += 1
      result[app.status] += 1
    }
    return result
  }, [items, query])

  // One indicator for the whole table: any cell edit that is being persisted right now.
  const saving = useMemo(() => Object.values(store.pending).find((edit) => edit.phase === 'saving'), [store.pending])
  const savingApp = saving && items.find((app) => app.id === saving.id)

  const moved = useMovedRows(items, status, query)
  const rows = useMemo(
    () =>
      sortByDate(
        items.filter((app) => matchesFilters(app, query, status) || moved.has(app.id)),
        sortDirection,
      ),
    [items, query, status, sortDirection, moved],
  )

  // Announce how many rows a search or tab change leaves, once the user stops typing.
  const filtersSeen = useRef(false)
  useEffect(() => {
    if (loadState !== 'ready') return
    if (!filtersSeen.current) {
      filtersSeen.current = true
      return
    }
    const timer = window.setTimeout(() => announce(`${pluralise(rows.length, 'application')} shown.`), 400)
    return () => window.clearTimeout(timer)
    // Only filter changes should announce, not edits that happen to move rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, status, loadState])

  // Tell the user what became of the applications saved in this browser, when they signed in.
  const { importResult, reload } = store
  useEffect(() => {
    if (!importResult) return
    if (importResult.kind === 'success') {
      const message = `Imported ${pluralise(importResult.count, 'application')} from this browser.`
      // Reacting to the import finishing: it happens outside React, so it can only arrive here.
      // oxlint-disable-next-line react/set-state-in-effect
      setNotice({ kind: 'success', message })
      announce(message)
    } else {
      setNotice({
        kind: 'error',
        message:
          'Couldn’t import the applications saved in this browser. They are still there and will be tried again.',
        retry: reload,
      })
    }
  }, [importResult, reload, announce])

  useEffect(() => {
    if (!notice) return
    // Failures stay until dismissed or retried.
    if (notice.kind === 'error') return
    const timer = window.setTimeout(() => setNotice(null), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  function handleCreated(created: Application) {
    draft.created()
    if (!matchesFilters(created, query, status)) {
      setQuery('')
      setStatus('All')
    }
    const message = `Added ${describe(created)}.`
    setNotice({ kind: 'success', message })
    announce(message)
    focusWhenReady(viewport === 'mobile' ? viewSelector(created.id) : cellSelector(created.id, 'role'))
  }

  function clearFilters() {
    setQuery('')
    setStatus('All')
    focusWhenReady(`#${tabId('All')}`)
  }

  const listProps = {
    store,
    rows,
    query,
    statusFilter: status,
    sortDirection,
    onToggleSort: () => setSortDirection((direction) => (direction === 'desc' ? 'asc' : 'desc')),
    draftOpen: draft.draftOpen,
    onAdd: draft.open,
    onDraftCancel: draft.cancel,
    onDraftCreated: handleCreated,
    onClearFilters: clearFilters,
    onNotice: setNotice,
    panelId: PANEL_ID,
    labelledBy: tabId(status),
    board,
    moved,
    prefill: draft.prefill,
    autofill: draft.rowActions,
  }

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>
        <div className={styles.pageHeader}>
          <div className={styles.intro}>
            <div className={styles.titleRow}>
              <h1 className={styles.title}>Applications</h1>
            </div>
            <p className={styles.subtitle}>Every opportunity, one place. Keep your job search moving.</p>
          </div>
          {viewport !== 'mobile' && (
            <div className={styles.headerActions}>
              {autofill.available && (
                <button
                  type="button"
                  className={`btn ${styles.addButton}`}
                  onClick={(event) => autofill.open(event.currentTarget)}
                  aria-haspopup="dialog"
                  data-autofill-button
                >
                  <Icon name="link" />
                  Fill from link
                </button>
              )}
              <button
                type="button"
                className={`btn btn-primary ${styles.addButton}`}
                onClick={draft.open}
                aria-disabled={draft.draftOpen || undefined}
                data-add-button
              >
                <Icon name="plus" />
                Add application
              </button>
            </div>
          )}
        </div>

        <div className={styles.area}>
          <Toolbar
            query={query}
            onQueryChange={setQuery}
            status={status}
            onStatusChange={setStatus}
            counts={counts}
            saving={Boolean(saving)}
            panelId={PANEL_ID}
            board={board}
            onBoardSave={saveBoard}
          />

          {notice && (
            <div
              className={`${styles.notice} ${notice.kind === 'error' ? styles.noticeError : ''}`}
              role={notice.kind === 'error' ? 'alert' : undefined}
            >
              <Icon name={notice.kind === 'error' ? 'info' : 'check'} />
              <span>{notice.message}</span>
              <span className={styles.noticeActions}>
                {notice.retry && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      const retry = notice.retry
                      setNotice(null)
                      retry?.()
                    }}
                  >
                    Retry
                  </button>
                )}
                <button type="button" className="link-btn" onClick={() => setNotice(null)}>
                  Dismiss
                </button>
              </span>
            </div>
          )}

          {viewport === 'mobile' ? (
            <MobileApplications {...listProps} />
          ) : viewport === 'tablet' ? (
            <StackedApplications {...listProps} />
          ) : (
            <ApplicationsTable {...listProps} />
          )}

          <p className={styles.guidance}>
            <Icon name="check" />
            {saving && savingApp
              ? `Saving ${FIELD_LABELS[saving.field].toLowerCase()} for ${describe(savingApp)}…`
              : viewport === 'mobile'
                ? 'Your applications are private.'
                : 'Your applications are private. Changes are saved when you confirm an edit.'}
          </p>
        </div>
      </main>

      {viewport === 'mobile' && <MobileAddButton onAdd={draft.open} onFill={autofill.available ? autofill.open : undefined} />}

      {autofill.popover && (
        <AutofillPopover
          key={autofill.popover.rowId ?? 'new'}
          anchor={autofill.popover.anchor}
          descriptionOnly={Boolean(autofill.popover.rowId)}
          onSubmit={autofill.submit}
          onClose={autofill.close}
        />
      )}

      {store.guestPrompt !== null && (
        <GuestImportDialog
          count={store.guestPrompt}
          busy={store.guestBusy}
          onImport={store.importGuest}
          onDiscard={store.discardGuest}
          onLater={store.postponeGuest}
        />
      )}
    </div>
  )
}
