import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { DraftPrefill } from '../../domain/autofill'
import { formatDate, todayISO } from '../../lib/dates'
import { focusWhenReady } from '../../lib/focus'
import { pluralise } from '../../lib/format'
import { NEW_APPLICATION_OPTIONS } from '../../domain/statusHistory'
import { validateDraft, type DraftInput, type DraftKey } from '../../domain/validation'
import { useAnnounce } from '../../state/announcer'
import { FIELD_LABELS, type Application, type ApplicationDraft, type FieldKey } from '../../domain/types'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { DatePickerModal } from '../../ui/DatePickerModal'
import { AiMark } from './AiMark'
import styles from './DraftRow.module.css'
import { FloatingError } from './FloatingError'
import { SalaryRangeInputs } from './SalaryRangeInputs'
import { Icon } from '../../ui/Icon'
import { StatusSelect } from '../status-history/StatusSelect'

interface DraftRowProps {
  onCreate: (draft: ApplicationDraft, attempt: number) => Promise<Application>
  onCreated: (created: Application) => void
  onCancel: () => void
  /** The columns shown, in order. A hidden one keeps its empty value (the date applied: today). */
  fields: readonly FieldKey[]
  /** What autofill found, to review before saving. */
  prefill?: DraftPrefill
}

type TextField = Exclude<FieldKey, 'status' | 'dateApplied' | 'salary' | 'recruiter'> | 'recruiterName' | 'recruiterEmail'

const LABELS: Record<TextField, string> = {
  ...FIELD_LABELS,
  recruiterName: 'Recruiter name',
  recruiterEmail: 'Recruiter email',
}

const PLACEHOLDERS: Record<TextField, string> = {
  role: 'Role',
  company: 'Company',
  foundAt: 'Where you found it',
  recruiterName: 'Recruiter name',
  recruiterEmail: 'Recruiter email',
  notes: 'Notes',
}

const draftSelector = (field: DraftKey) => `[data-draft="${field}"]`

/** The in-table row used to add an application. Stays editable until it is added or discarded. */
export function DraftRow({ onCreate, onCreated, onCancel, fields, prefill }: DraftRowProps) {
  const announce = useAnnounce()
  const [initial] = useState<DraftInput>(
    () =>
      prefill?.values ?? {
        role: '',
        company: '',
        salary: '',
        salaryMax: '',
        status: 'Applied',
        foundAt: '',
        recruiterName: '',
        recruiterEmail: '',
        notes: '',
        dateApplied: todayISO(),
        url: '',
      },
  )
  const [ai, setAi] = useState<readonly DraftKey[]>(() => prefill?.ai ?? [])
  const [input, setInput] = useState<DraftInput>(initial)
  const [errors, setErrors] = useState<Partial<Record<DraftKey, string>>>({})
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [statusOpen, setStatusOpen] = useState(false)
  const [dateOpen, setDateOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const attempt = useRef(0)

  useEffect(() => {
    focusWhenReady(draftSelector('role'))
  }, [])

  const dirty = (Object.keys(input) as DraftKey[]).some((key) => input[key] !== initial[key])

  function update<K extends keyof DraftInput>(field: K, value: DraftInput[K]) {
    setInput((prev) => ({ ...prev, [field]: value }))
    // Editing a field means it has been checked.
    setAi((prev) => prev.filter((key) => key !== (field === 'salaryMax' ? 'salary' : field)))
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
      <tr className={`${styles.row} ${prefill ? styles.review : ''}`} onKeyDown={handleKeyDown} aria-label="New application">
        {fields.map((field, index) => (
          <td key={field} className={`${styles.cell} ${index === 0 ? styles.first : ''}`}>
            {field !== 'recruiter' && ai.includes(field) && (
              <span className={styles.aiAnchor}>
                <AiMark />
              </span>
            )}
            {field === 'status' ? (
              <StatusSelect
                variant="input"
                value={input.status}
                options={NEW_APPLICATION_OPTIONS}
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
            ) : field === 'salary' ? (
              <SalaryRangeInputs
                size="draft"
                min={input.salary}
                max={input.salaryMax}
                idPrefix="draft"
                subject="new application"
                errors={{ salary: errors.salary, salaryMax: errors.salaryMax }}
                readOnly={submitting}
                dataDraft
                onChange={(end, value) => {
                  update(end, value)
                  // The maximum is checked against the minimum, so an edit to either clears both messages.
                  setErrors(({ salary: _min, salaryMax: _max, ...rest }) => rest)
                }}
              />
            ) : field === 'recruiter' ? (
              <div className={styles.pair}>
                {(['recruiterName', 'recruiterEmail'] as const).map((part) => (
                  <TextControl
                    key={part}
                    field={part}
                    value={input[part]}
                    error={errors[part]}
                    disabled={submitting}
                    onChange={(value) => update(part, value)}
                  />
                ))}
              </div>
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
      <tr className={`${styles.actionsRow} ${prefill ? styles.review : ''}`}>
        <td colSpan={fields.length + 1} className={`${styles.actions} ${styles.first}`}>
          <div className={styles.actionsInner}>
            {failure ? (
              <p className={styles.failure} role="alert">
                {failure}
              </p>
            ) : (
              <p className={styles.hint}>
                <span className={styles.hintTitle}>{prefill ? 'Review application' : 'New application'}</span> Role and company are required. Enter to add · Esc to{' '}
                {prefill ? 'review later' : 'cancel'}
              </p>
            )}
            <div className={styles.buttons}>
              <button type="button" className="btn" onClick={requestCancel} disabled={submitting}>
                {prefill ? 'Review later' : 'Cancel'}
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
          title={prefill ? 'Discard your edits?' : 'Discard this application?'}
          message={prefill ? 'Your changes will be lost. The autofill row stays, to review later.' : 'What you’ve entered so far will be lost.'}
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
  const fieldRef = useRef<HTMLDivElement>(null)
  const common = {
    className: `${styles.control} ${error ? styles.invalid : ''}`,
    // Autofill's notes have line breaks. They show as spaces, and are saved unless the notes are edited.
    value: value.replace(/\n+/g, ' '),
    placeholder: PLACEHOLDERS[field],
    'aria-label': `${LABELS[field]}, new application`,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
    'aria-required': field === 'role' || field === 'company' ? true : undefined,
    readOnly: disabled,
    'data-draft': field,
  }
  return (
    <div ref={fieldRef} className={styles.field}>
      <input
        {...common}
        type="text"
        inputMode={field === 'recruiterEmail' ? 'email' : 'text'}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
      {error && (
        <FloatingError anchor={fieldRef} id={errorId}>
          {error}
        </FloatingError>
      )}
    </div>
  )
}
