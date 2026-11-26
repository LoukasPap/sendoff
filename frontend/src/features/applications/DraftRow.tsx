import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { formatDate, todayISO } from '../../lib/dates'
import { focusWhenReady } from '../../lib/focus'
import { pluralise } from '../../lib/format'
import { newStep, statusOptions, type StatusOption } from '../../domain/statusHistory'
import { validateDraft, type DraftInput } from '../../domain/validation'
import { useAnnounce } from '../../state/announcer'
import { FIELDS, FIELD_LABELS, type Application, type ApplicationDraft, type FieldKey } from '../../domain/types'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { DatePickerModal } from '../../ui/DatePickerModal'
import styles from './DraftRow.module.css'
import { Icon } from '../../ui/Icon'
import { StatusSelect } from '../status-history/StatusSelect'

// A new application starts as Applied plus, at most, one more step, so the same rules apply
// as for a step added after Applied: no Offer yet to accept or negotiate.
const DRAFT_STATUS_OPTIONS: StatusOption[] = [{ status: 'Applied' }, ...statusOptions([newStep('Applied')], 1, false)]

interface DraftRowProps {
  onCreate: (draft: ApplicationDraft, attempt: number) => Promise<Application>
  onCreated: (created: Application) => void
  onCancel: () => void
}

type TextField = Exclude<FieldKey, 'status' | 'dateApplied'>

const PLACEHOLDERS: Record<TextField, string> = {
  role: 'Role',
  company: 'Company',
  salary: 'Yearly salary in €',
  foundAt: 'Where you found it',
  notes: 'Notes',
}

const draftSelector = (field: FieldKey) => `[data-draft="${field}"]`

/** The in-table row used to add an application. Stays editable until it is added or discarded. */
export function DraftRow({ onCreate, onCreated, onCancel }: DraftRowProps) {
  const announce = useAnnounce()
  const [initial] = useState<DraftInput>(() => ({
    role: '',
    company: '',
    salary: '',
    status: 'Applied',
    foundAt: '',
    notes: '',
    dateApplied: todayISO(),
  }))
  const [input, setInput] = useState<DraftInput>(initial)
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({})
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [statusOpen, setStatusOpen] = useState(false)
  const [dateOpen, setDateOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const attempt = useRef(0)

  useEffect(() => {
    focusWhenReady(draftSelector('role'))
  }, [])

  const dirty = FIELDS.some((field) => input[field] !== initial[field])

  function update<K extends keyof DraftInput>(field: K, value: DraftInput[K]) {
    setInput((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  function requestCancel() {
    if (submitting) return
    if (dirty) setConfirmOpen(true)
    else onCancel()
  }

  async function submit() {
    if (submitting) return
    const result = validateDraft(input)
    setErrors(result.errors)
    if (!result.draft) {
      const count = Object.keys(result.errors).length
      announce(`${pluralise(count, 'field')} need${count === 1 ? 's' : ''} attention. ${result.errors[result.firstInvalid!]}`, 'assertive')
      focusWhenReady(draftSelector(result.firstInvalid!))
      return
    }
    setSubmitting(true)
    setFailure(null)
    attempt.current += 1
    try {
      const created = await onCreate(result.draft, attempt.current)
      onCreated(created)
    } catch {
      setSubmitting(false)
      setFailure('Couldn’t add this application. Check your connection and try again.')
      announce('Couldn’t add this application. Your entries are kept; try again.', 'assertive')
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTableRowElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      requestCancel()
    } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      void submit()
    }
  }

  return (
    <>
      <tr className={styles.row} onKeyDown={handleKeyDown} aria-label="New application">
        {(['role', 'company', 'salary', 'status', 'foundAt', 'notes', 'dateApplied'] as const).map((field, index) => (
          <td key={field} className={`${styles.cell} ${index === 0 ? styles.first : ''}`}>
            {field === 'status' ? (
              <StatusSelect
                variant="input"
                value={input.status}
                options={DRAFT_STATUS_OPTIONS}
                open={statusOpen}
                onOpen={() => setStatusOpen(true)}
                onClose={() => setStatusOpen(false)}
                onSelect={(status) => update('status', status)}
                label="Status, new application"
                dataAttr={{ 'data-draft': 'status' }}
                disabled={submitting}
              />
            ) : field === 'dateApplied' ? (
              <button
                type="button"
                className={`${styles.control} ${styles.dateButton} ${errors.dateApplied ? styles.invalid : ''}`}
                aria-haspopup="dialog"
                aria-label={`Date applied: ${formatDate(input.dateApplied || null)}, new application. Change`}
                data-draft="dateApplied"
                disabled={submitting}
                onClick={() => setDateOpen(true)}
              >
                <span>{input.dateApplied ? formatDate(input.dateApplied) : 'Pick a date'}</span>
                <Icon name="calendar" />
              </button>
            ) : (
              <TextControl
                field={field}
                value={input[field]}
                error={errors[field]}
                disabled={submitting}
                onChange={(value) => update(field, value)}
              />
            )}
          </td>
        ))}
        <td className={styles.cell} aria-hidden="true" />
      </tr>
      <tr className={styles.actionsRow}>
        <td colSpan={8} className={`${styles.actions} ${styles.first}`}>
          <div className={styles.actionsInner}>
            {failure ? (
              <p className={styles.failure} role="alert">
                {failure}
              </p>
            ) : (
              <p className={styles.hint}>
                <span className={styles.hintTitle}>New application</span> Role and company are required. Enter to add · Esc to cancel
              </p>
            )}
            <div className={styles.buttons}>
              <button type="button" className="btn" onClick={requestCancel} disabled={submitting}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void submit()} aria-disabled={submitting || undefined}>
                {submitting ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    Adding…
                  </>
                ) : failure ? (
                  'Retry'
                ) : (
                  'Add application'
                )}
              </button>
            </div>
          </div>
        </td>
      </tr>

      {dateOpen && (
        <DatePickerModal
          title={FIELD_LABELS.dateApplied}
          description="New application"
          value={input.dateApplied || null}
          onSave={(value) => {
            update('dateApplied', value ?? '')
            setDateOpen(false)
            focusWhenReady(draftSelector('dateApplied'))
          }}
          onCancel={() => {
            setDateOpen(false)
            focusWhenReady(draftSelector('dateApplied'))
          }}
        />
      )}
      {confirmOpen && (
        <ConfirmDialog
          title="Discard this application?"
          message="What you’ve entered so far will be lost."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          onConfirm={() => {
            setConfirmOpen(false)
            onCancel()
          }}
          onCancel={() => {
            setConfirmOpen(false)
            focusWhenReady(draftSelector('role'))
          }}
        />
      )}
    </>
  )
}

interface TextControlProps {
  field: TextField
  value: string
  error?: string
  disabled: boolean
  onChange: (value: string) => void
}

function TextControl({ field, value, error, disabled, onChange }: TextControlProps) {
  const errorId = `draft-error-${field}`
  return (
    <div className={styles.field}>
      <input
        className={`${styles.control} ${error ? styles.invalid : ''}`}
        type="text"
        value={value}
        placeholder={PLACEHOLDERS[field]}
        aria-label={`${FIELD_LABELS[field]}, new application`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        aria-required={field === 'role' || field === 'company' ? true : undefined}
        inputMode={field === 'salary' ? 'decimal' : 'text'}
        autoComplete="off"
        readOnly={disabled}
        data-draft={field}
        onChange={(event) => onChange(event.target.value)}
      />
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  )
}
