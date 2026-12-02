import { useState } from 'react'
import { cellSelector, focusWhenReady } from '../../lib/focus'
import { describe, fieldValue, sameValue } from '../../lib/format'
import { FIELDS, FIELD_LABELS, type Application, type FieldKey, type FieldValue } from '../../domain/types'
import { useAnnounce } from '../../state/announcer'
import type { CommitVia } from './EditableCell'
import { pendingKey, type ApplicationsStore } from './useApplications'

interface EditTarget {
  id: string
  field: FieldKey
}

export function focusCell(id: string, field: FieldKey) {
  focusWhenReady(cellSelector(id, field))
}

/**
 * The one table cell being edited, and saving, retrying or dropping what was typed in it.
 * `order` is the fields in screen order, which Tab and Shift+Tab follow out of an editor.
 */
export function useCellEditing(store: ApplicationsStore, order: readonly FieldKey[] = FIELDS) {
  const announce = useAnnounce()
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const { pending } = store

  function isEditing(id: string, field: FieldKey) {
    return editing?.id === id && editing.field === field
  }

  function cancel(app: Application, field: FieldKey, restoreFocus: boolean) {
    setEditing(null)
    if (restoreFocus) focusCell(app.id, field)
  }

  async function commit(app: Application, field: FieldKey, value: FieldValue, via: CommitVia) {
    setEditing(null)

    if (via === 'tab' || via === 'shift-tab') {
      const neighbour = order[order.indexOf(field) + (via === 'tab' ? 1 : -1)]
      focusCell(app.id, neighbour ?? field)
    } else if (via !== 'blur') {
      focusCell(app.id, field)
    }

    if (sameValue(value, fieldValue(app, field))) {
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

  return {
    isEditing,
    start: (id: string, field: FieldKey) => setEditing({ id, field }),
    stop: () => setEditing(null),
    cancel,
    commit,
    retry,
    discard,
  }
}
