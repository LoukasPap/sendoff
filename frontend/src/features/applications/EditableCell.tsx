import { useState } from 'react'
import { cellKey } from '../../lib/focus'
import { describe, displayValue, fieldValue, toInputValue } from '../../lib/format'
import type { PendingEdit } from './useApplications'
import { FIELD_LABELS, type Application, type FieldKey, type FieldValue, type RecruiterContact, type SalaryRange } from '../../domain/types'
import { DateAppliedNote } from './DateAppliedNote'
import styles from './EditableCell.module.css'
import { InlineEditor, type EditorExit } from './InlineEditor'
import { RecruiterEditor } from './RecruiterEditor'
import { SalaryRangeEditor } from './SalaryRangeEditor'
import { SaveFeedback } from './SaveFeedback'
import { Icon } from '../../ui/Icon'
import { useCursorTip } from '../../ui/useCursorTip'
import { useSalaryPeriod } from '../../state/salaryPeriod'

export type CommitVia = EditorExit | 'select' | 'save'

interface EditableCellProps {
  app: Application
  /** Every field but status, which the table shows as StatusHistoryTrigger. */
  field: Exclude<FieldKey, 'status'>
  editing: boolean
  pending?: PendingEdit
  onStartEdit: () => void
  onCommit: (value: FieldValue, via: CommitVia) => void
  /** `restoreFocus` is false when the user clicked elsewhere. */
  onCancel: (restoreFocus: boolean) => void
  onRetry: () => void
  onDiscard: () => void
  /** For "Date applied", which isn't edited here: opens the status history instead. */
  onOpenHistory: () => void
  /** `table`: a 60px `<td>` in the desktop table. `stacked`: a compact `<div>` in a tablet row. */
  variant?: 'table' | 'stacked'
  /** Extra class for the wrapper, e.g. the tablet row's per-field typography. */
  className?: string
  /** The job posting: a link to it shows at the end of the cell. */
  link?: string
}

export function EditableCell({
  app,
  field,
  editing,
  pending,
  onStartEdit,
  onCommit,
  onCancel,
  onRetry,
  onDiscard,
  onOpenHistory,
  variant = 'table',
  className = '',
  link,
}: EditableCellProps) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const label = FIELD_LABELS[field]
  const { period } = useSalaryPeriod()
  const saving = pending?.phase === 'saving'
  const failed = pending?.phase === 'error'
  const current: FieldValue = pending ? pending.value : fieldValue(app, field)
  // A pending salary or recruiter holds two properties; any other field holds the one value.
  const paired = field === 'salary' || field === 'recruiter'
  const shown = pending
    ? ({ ...app, ...(paired ? (pending.value as SalaryRange | RecruiterContact) : { [field]: pending.value }) } as Application)
    : app
  const text = displayValue(shown, field, period)
  const target = describe(app)
  const cellAttr = { 'data-cell': cellKey(app.id, field) }
  // The notes are clipped in the table, so hovering them shows the whole text beside the mouse.
  const noteTip = useCursorTip(field === 'notes' && !editing && text !== '—' ? text : undefined)

  let body
  if (editing && field === 'salary') {
    body = (
      <SalaryRangeEditor
        initialValue={current as SalaryRange}
        subject={target}
        compact={variant === 'stacked'}
        onCommit={onCommit}
        onCancel={() => onCancel(true)}
      />
    )
  } else if (editing && field === 'recruiter') {
    body = (
      <RecruiterEditor
        initialValue={current as RecruiterContact}
        subject={target}
        compact={variant === 'stacked'}
        onCommit={onCommit}
        onCancel={() => onCancel(true)}
      />
    )
  } else if (editing && field !== 'dateApplied' && field !== 'salary' && field !== 'recruiter') {
    body = (
      <InlineEditor
        field={field}
        initialValue={toInputValue(current as string | number | null)}
        label={`${label}, ${target}`}
        compact={variant === 'stacked'}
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
          className={`${styles.cell} ${link ? styles.withLink : ''}`}
          aria-label={`${label}: ${text}. ${target}. ${field === 'dateApplied' ? 'Changed in the status history' : 'Edit'}`}
          aria-haspopup={field === 'dateApplied' ? 'dialog' : undefined}
          aria-expanded={field === 'dateApplied' ? editing : undefined}
          aria-disabled={saving || undefined}
          onClick={() => {
            if (saving) return
            if (editing && field === 'dateApplied') onCancel(true)
            else onStartEdit()
          }}
          onDoubleClick={() => {
            if (!saving && !editing) onStartEdit()
          }}
          {...cellAttr}
          {...noteTip.handlers}
        >
          {field === 'recruiter' && text !== '—' ? (
            <Recruiter name={shown.recruiterName} email={shown.recruiterEmail} />
          ) : (
            <Value field={field} text={text} />
          )}
        </button>
        {noteTip.tip}
        {editing && field === 'dateApplied' && anchor && (
          <DateAppliedNote anchor={anchor} onOpenHistory={onOpenHistory} onClose={onCancel} />
        )}
        {link && (
          <a className={styles.link} href={link} target="_blank" rel="noopener noreferrer" aria-label={`Job posting for ${target} (opens in a new tab)`} title="Open job posting">
            <Icon name="external" />
          </a>
        )}
      </>
    )
  }

  const Wrapper = variant === 'stacked' ? 'div' : 'td'
  return (
    <Wrapper
      className={`${styles.td} ${variant === 'stacked' ? styles.stacked : ''} ${failed ? styles.failed : ''} ${saving ? styles.saving : ''} ${editing ? styles.editing : ''} ${className}`}
      aria-busy={saving || undefined}
    >
      {body}
      {pending && <SaveFeedback pending={pending} fieldName={label.toLowerCase()} onRetry={onRetry} onDiscard={onDiscard} />}
    </Wrapper>
  )
}

/** The name with the email under it, each cut with "…" when too long; whichever there is. */
function Recruiter({ name, email }: { name?: string; email?: string }) {
  return (
    <span className={styles.lines}>
      {name && <span>{name}</span>}
      {email && <span>{email}</span>}
    </span>
  )
}

function Value({ field, text }: { field: FieldKey; text: string }) {
  const empty = text === '—'
  return <span className={`${styles.text} ${field === 'notes' ? styles.notes : ''} ${empty ? styles.empty : ''}`}>{text}</span>
}
