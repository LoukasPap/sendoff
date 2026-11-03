import { useState } from 'react'
import { cellKey } from '../lib/focus'
import { describe, displayValue, toInputValue } from '../lib/format'
import type { PendingEdit } from '../state/useApplications'
import { FIELD_LABELS, type Application, type FieldKey, type FieldValue, type Status } from '../types'
import { DatePickerModal } from './DatePickerModal'
import styles from './EditableCell.module.css'
import { InlineEditor, type EditorExit } from './InlineEditor'
import { NotesEditor } from './NotesEditor'
import { SaveFeedback } from './SaveFeedback'
import { StatusSelect } from './StatusSelect'

export type CommitVia = EditorExit | 'select' | 'save'

interface EditableCellProps {
  app: Application
  field: FieldKey
  editing: boolean
  pending?: PendingEdit
  onStartEdit: () => void
  onCommit: (value: FieldValue, via: CommitVia) => void
  /** `restoreFocus` is false when the user clicked elsewhere. */
  onCancel: (restoreFocus: boolean) => void
  onRetry: () => void
  onDiscard: () => void
}

export function EditableCell({ app, field, editing, pending, onStartEdit, onCommit, onCancel, onRetry, onDiscard }: EditableCellProps) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const label = FIELD_LABELS[field]
  const saving = pending?.phase === 'saving'
  const failed = pending?.phase === 'error'
  const current: FieldValue = pending ? pending.value : (app[field] as FieldValue)
  const shown = pending ? ({ ...app, [field]: pending.value } as Application) : app
  const text = displayValue(shown, field)
  const target = describe(app)
  const cellAttr = { 'data-cell': cellKey(app.id, field) }

  let body
  if (field === 'status') {
    body = (
      <StatusSelect
        value={current as Status}
        open={editing}
        onOpen={onStartEdit}
        onClose={(reason) => {
          if (reason !== 'select') onCancel(reason !== 'outside')
        }}
        onSelect={(status) => onCommit(status, 'select')}
        label={`${label}, ${target}`}
        dataAttr={cellAttr}
        disabled={saving}
      />
    )
  } else if (editing && field !== 'dateApplied' && field !== 'notes') {
    body = (
      <InlineEditor
        field={field}
        initialValue={toInputValue(current)}
        label={`${label}, ${target}`}
        onCommit={onCommit}
        onCancel={() => onCancel(true)}
      />
    )
  } else {
    body = (
      <>
        <button
          ref={setAnchor}
          type="button"
          className={styles.cell}
          aria-label={`${label}: ${text}. ${target}. Edit`}
          aria-haspopup={field === 'dateApplied' ? 'dialog' : undefined}
          aria-disabled={saving || undefined}
          onClick={() => {
            if (!saving) onStartEdit()
          }}
          onDoubleClick={() => {
            if (!saving && !editing) onStartEdit()
          }}
          {...cellAttr}
        >
          <Value field={field} text={text} />
        </button>
        {editing && field === 'notes' && anchor && (
          <NotesEditor
            anchor={anchor}
            initialValue={toInputValue(current)}
            label={`${label}, ${target}`}
            onCommit={onCommit}
            onCancel={() => onCancel(true)}
          />
        )}
        {editing && field === 'dateApplied' && (
          <DatePickerModal
            title={label}
            description={target}
            value={current as string | null}
            onSave={(value) => onCommit(value, 'save')}
            onCancel={() => onCancel(true)}
          />
        )}
      </>
    )
  }

  return (
    <td className={`${styles.td} ${failed ? styles.failed : ''} ${saving ? styles.saving : ''} ${editing ? styles.editing : ''}`} aria-busy={saving || undefined}>
      {body}
      {pending && <SaveFeedback pending={pending} fieldName={label.toLowerCase()} onRetry={onRetry} onDiscard={onDiscard} />}
    </td>
  )
}

function Value({ field, text }: { field: FieldKey; text: string }) {
  const empty = text === '—'
  return <span className={`${styles.text} ${field === 'notes' ? styles.notes : ''} ${empty ? styles.empty : ''}`}>{text}</span>
}
