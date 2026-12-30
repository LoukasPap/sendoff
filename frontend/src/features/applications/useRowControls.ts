import { useState } from 'react'
import { todayISO } from '../../lib/dates'
import { focusWhenReady } from '../../lib/focus'
import { describe } from '../../lib/format'
import { staleFor } from '../../domain/statusHistory'
import { FIELDS, type Application, type FieldKey } from '../../domain/types'
import { useAnnounce } from '../../state/announcer'
import type { ApplicationRowProps } from './ApplicationRow'
import type { RowMenuAction } from './RowActions'
import { pendingKey, type ApplicationsStore } from './useApplications'
import { useCellEditing } from './useCellEditing'
import { useHistoryView } from './useHistoryView'

/** Outcome of a row-level action, shown by the page as a dismissible banner. */
export interface RowNotice {
  kind: 'success' | 'error'
  message: string
  retry?: () => void
}

/** The fields of a tablet row (StackedRow) in screen order, which Tab follows out of an editor. */
export const STACKED_ORDER: readonly FieldKey[] = ['role', 'company', 'status', 'salary', 'dateApplied', 'foundAt', 'recruiter', 'notes']

/**
 * Everything the desktop table and the tablet list share: the cell being edited, the open status
 * history, the open row menu, and archiving or deleting a row. `order` is the shown fields in screen
 * order; `staleDays` is the board's reminder period.
 */
export function useRowControls(
  store: ApplicationsStore,
  panelId: string,
  onNotice: (notice: RowNotice) => void,
  { order, staleDays }: { order: readonly FieldKey[]; staleDays: number },
) {
  const announce = useAnnounce()
  const editing = useCellEditing(store, order)
  const history = useHistoryView()
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Application | null>(null)
  const [linking, setLinking] = useState<Application | null>(null)
  const { pending, rowBusy } = store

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
      const message = `Couldn’t ${action} ${name}. The application hasn’t changed.`
      onNotice({ kind: 'error', message, retry: () => void runRowAction(app, action) })
      announce(message, 'assertive')
      focusWhenReady(`[data-row-actions="${app.id}"]`)
    }
  }

  /** The props of one row, whichever layout draws it. */
  const today = todayISO()

  function rowProps(app: Application): ApplicationRowProps {
    return {
      app,
      fields: order,
      stale: staleFor(app.statusHistory, staleDays, today),
      busy: Boolean(rowBusy[app.id]),
      editingField: FIELDS.find((field) => editing.isEditing(app.id, field)) ?? null,
      pendingFor: (field) => pending[pendingKey(app.id, field)],
      historyOpen: history.openId === app.id,
      menuOpen: menuOpenId === app.id,
      onToggleHistory: () => {
        editing.stop()
        history.toggle(app.id)
      },
      onStartEdit: (field) => editing.start(app.id, field),
      onCommit: (field, value, via) => void editing.commit(app, field, value, via),
      onCancel: (field, restoreFocus) => editing.cancel(app, field, restoreFocus),
      onRetry: (field) => void editing.retry(app, field),
      onDiscard: (field) => editing.discard(app, field),
      onEditDateApplied: () => {
        editing.stop()
        history.editDateApplied(app.id)
      },
      onOpenMenu: () => {
        editing.stop()
        setMenuOpenId(app.id)
      },
      onCloseMenu: () => setMenuOpenId((current) => (current === app.id ? null : current)),
      onSelectAction: (action) => {
        if (action === 'delete') setDeleting(app)
        else if (action === 'link') setLinking(app)
        else void runRowAction(app, 'archive')
      },
    }
  }

  return {
    history,
    deleting,
    linking,
    rowProps,
    saveLink: (url: string, attempt: number) => store.updateApplication(linking!.id, { url }, attempt),
    closeLinking(saved: Application | null) {
      const target = linking
      setLinking(null)
      if (!target) return
      if (saved) {
        const message = saved.url ? `Saved the job link for ${describe(saved)}.` : `Removed the job link for ${describe(saved)}.`
        onNotice({ kind: 'success', message })
        announce(message)
      }
      focusWhenReady(`[data-row-actions="${target.id}"]`)
    },
    confirmDelete() {
      const target = deleting
      setDeleting(null)
      if (target) void runRowAction(target, 'delete')
    },
    cancelDelete() {
      const target = deleting
      setDeleting(null)
      if (target) focusWhenReady(`[data-row-actions="${target.id}"]`)
    },
  }
}

export type RowControls = ReturnType<typeof useRowControls>
