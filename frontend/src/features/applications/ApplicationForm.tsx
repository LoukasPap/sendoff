import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { formatDate, todayISO } from '../../lib/dates'
import { focusWhenReady } from '../../lib/focus'
import { describe, pluralise, sameValue, toInputValue } from '../../lib/format'
import { NEW_APPLICATION_OPTIONS } from '../../domain/statusHistory'
import { validateDraft, type DraftInput, type DraftKey } from '../../domain/validation'
import { useAnnounce } from '../../state/announcer'
import type { DraftPrefill } from '../../domain/autofill'
import { FIELD_LABELS, type Application, type ApplicationDraft, type StatusStep } from '../../domain/types'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { DatePickerModal } from '../../ui/DatePickerModal'
import { Icon } from '../../ui/Icon'
import { StatusSelect } from '../status-history/StatusSelect'
import { AiMark } from './AiMark'
import styles from './ApplicationForm.module.css'
import { FormTextField, type TextField } from './FormTextField'
import { SalaryRangeInputs } from './SalaryRangeInputs'

/** The text fields an edit can change. Status and date applied come from the status history. */
const EDITABLE: TextField[] = ['role', 'company', 'foundAt', 'notes', 'url']

/** What the saving line calls one saved input. */
function savingLabel(key: DraftKey): string {
  if (key === 'url') return 'job link'
  if (key === 'salaryMax') return 'salary'
  if (key === 'recruiterName' || key === 'recruiterEmail') return 'recruiter'
  return FIELD_LABELS[key].toLowerCase()
}

const draftSelector = (field: DraftKey) => `[data-draft="${field}"]`

export interface FormParts {
  /** The form itself: every field plus the saving / error line. */
  fields: ReactNode
  /** Cancel and submit buttons. They may be rendered outside `fields`. */
  actions: ReactNode
  /** Cancel, asking first when there are unsaved entries. */
  requestCancel: () => void
}

/** Edit only: the status history editor, shown below Notes and saved in the same request. */
export interface FormHistory {
  editor: ReactNode
  dirty: boolean
  /** The steps to save, or null after the editor shows what is wrong with them. */
  validate: () => StatusStep[] | null
}

interface ApplicationFormProps {
  /** `sheet`: the mobile drawer, one column with paired short fields. `card`: the tablet inline card, two columns. */
  layout: 'sheet' | 'card'
  /** The record being edited. Without it the form adds a new application. */
  app?: Application
  /** Adding: what autofill found, to review before saving. */
  prefill?: DraftPrefill
  onCreate?: (draft: ApplicationDraft, attempt: number) => Promise<Application>
  onUpdate?: (patch: Partial<ApplicationDraft>, attempt: number) => Promise<Application>
  /** Called once everything is saved, or with null when an edit changed nothing. */
  onDone: (result: Application | null) => void
  onCancel: () => void
  history?: FormHistory
  children: (parts: FormParts) => ReactNode
}

function toInput(app: Application | undefined): DraftInput {
  if (!app) {
    return {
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
    }
  }
  // An edit never sends the status history, so status and date only need to pass validation.
  return {
    role: app.role,
    company: app.company,
    salary: toInputValue(app.salary),
    salaryMax: toInputValue(app.salaryMax),
    status: 'Applied',
    foundAt: app.foundAt,
    recruiterName: app.recruiterName ?? '',
    recruiterEmail: app.recruiterEmail ?? '',
    notes: app.notes,
    dateApplied: app.dateApplied ?? '',
    url: app.url ?? '',
  }
}

/**
 * Add / edit form shared by the mobile drawers and the tablet inline card. Every field is
 * saved together: on failure the entries stay, an error shows and the submit button retries.
 * Adding picks the first status and the date applied; editing changes both through the status
 * history, when one is given.
 */
export function ApplicationForm({ layout, app, prefill, onCreate, onUpdate, onDone, onCancel, history, children }: ApplicationFormProps) {
  const announce = useAnnounce()
  const formId = useId()
  const [initial] = useState(() => prefill?.values ?? toInput(app))
  const [ai, setAi] = useState<readonly DraftKey[]>(() => prefill?.ai ?? [])
  const [input, setInput] = useState<DraftInput>(initial)
  const [errors, setErrors] = useState<Partial<Record<DraftKey, string>>>({})
  const [saving, setSaving] = useState<DraftKey[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [statusOpen, setStatusOpen] = useState(false)
  const [dateOpen, setDateOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const attempt = useRef(0)
  const editing = Boolean(app)
  const submitting = saving !== null

  const changed = (field: DraftKey) => input[field] !== initial[field]
  const dirty = (Object.keys(input) as DraftKey[]).some(changed) || Boolean(history?.dirty)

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

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    if (submitting) return
    const result = validateDraft(input)
    setErrors(result.errors)
    if (!result.draft) {
      const count = Object.keys(result.errors).length
      announce(`${pluralise(count, 'field')} need${count === 1 ? 's' : ''} attention. ${result.errors[result.firstInvalid!]}`, 'assertive')
      focusWhenReady(draftSelector(result.firstInvalid!))
      return
    }
    const draft = result.draft
    const steps = history?.dirty ? history.validate() : null
    if (history?.dirty && !steps) {
      focusWhenReady('[data-history-error]')
      return
    }

    let fields = Object.keys(input) as DraftKey[]
    let patch: Partial<ApplicationDraft> = draft
    if (app) {
      fields = EDITABLE.filter((field) => !sameValue(draft[field], app[field]))
      patch = Object.fromEntries(fields.map((field) => [field, draft[field as TextField]])) as Partial<ApplicationDraft>
      // The salary goes as both ends, so the range changes together.
      if (draft.salary !== app.salary || draft.salaryMax !== app.salaryMax) {
        fields.unshift('salary')
        patch.salary = draft.salary
        patch.salaryMax = draft.salaryMax
      }
      // So do the recruiter's name and email.
      if (!sameValue(draft.recruiterName, app.recruiterName) || !sameValue(draft.recruiterEmail, app.recruiterEmail)) {
        fields.push('recruiterName')
        patch.recruiterName = draft.recruiterName
        patch.recruiterEmail = draft.recruiterEmail
      }
      if (steps) {
        fields.push('status')
        patch.statusHistory = steps
      }
      if (fields.length === 0) {
        onDone(null)
        return
      }
    }

    setSaving(fields)
    setFailure(null)
    attempt.current += 1
    try {
      const saved = app ? await onUpdate!(patch, attempt.current) : await onCreate!(draft, attempt.current)
      onDone(saved)
    } catch {
      setSaving(null)
      const message = app
        ? 'Couldn’t save your changes. Check your connection and try again.'
        : 'Couldn’t add this application. Check your connection and try again.'
      setFailure(message)
      announce(`${message} Your entries are kept.`, 'assertive')
    }
  }

  const textField = (field: TextField) => (
    <FormTextField
      key={field}
      field={field}
      id={`${formId}-${field}`}
      value={input[field]}
      error={errors[field]}
      showRequired={!editing}
      edited={editing && changed(field)}
      readOnly={submitting}
      ai={ai.includes(field)}
      className={styles[field]}
      onChange={(value) => update(field, value)}
    />
  )

  const subject = app ? describe(app) : 'new application'

  const savingLine =
    saving && app
      ? saving.length === 1
        ? `Saving ${savingLabel(saving[0])} for ${describe(app)}…`
        : `Saving ${pluralise(saving.length, 'change')} for ${describe(app)}…`
      : null

  const fields = (
    <form id={formId} className={`${styles.form} ${styles[layout]}`} noValidate onSubmit={(event) => void submit(event)} aria-busy={submitting || undefined}>
      {textField('role')}
      {textField('company')}
      <div className={styles.field}>
        <div className={styles.labelRow}>
          <span className={styles.label}>Salary · EUR / year</span>
          {ai.includes('salary') && <AiMark />}
        </div>
        <SalaryRangeInputs
          size={layout}
          min={input.salary}
          max={input.salaryMax}
          idPrefix={`${formId}-salary`}
          subject={subject}
          errors={{ salary: errors.salary, salaryMax: errors.salaryMax }}
          edited={editing ? { salary: changed('salary'), salaryMax: changed('salaryMax') } : undefined}
          readOnly={submitting}
          dataDraft
          onChange={(end, value) => {
            update(end, value)
            // The maximum is checked against the minimum, so an edit to either clears both messages.
            setErrors(({ salary: _min, salaryMax: _max, ...rest }) => rest)
          }}
        />
      </div>
      {!editing && (
        <div className={styles.field}>
          <span className={styles.label}>Status</span>
          <StatusSelect
            variant="input"
            value={input.status}
            options={NEW_APPLICATION_OPTIONS}
            open={statusOpen}
            onOpen={() => setStatusOpen(true)}
            onClose={() => setStatusOpen(false)}
            onSelect={(status) => update('status', status)}
            label={`Status, ${subject}`}
            dataAttr={{ 'data-draft': 'status' }}
            disabled={submitting}
          />
          {errors.status && <p className={styles.error}>{errors.status}</p>}
        </div>
      )}
      {textField('foundAt')}
      {!editing && (
        <div className={styles.field}>
          <span className={styles.label}>{FIELD_LABELS.dateApplied}</span>
          <button
            type="button"
            className={`${styles.control} ${styles.dateButton} ${errors.dateApplied ? styles.invalid : ''}`}
            aria-haspopup="dialog"
            aria-label={`Date applied: ${formatDate(input.dateApplied || null)}, ${subject}. Change`}
            data-draft="dateApplied"
            disabled={submitting}
            onClick={() => setDateOpen(true)}
          >
            <span>{input.dateApplied ? formatDate(input.dateApplied) : 'Pick a date'}</span>
            <Icon name="calendar" />
          </button>
        </div>
      )}
      {textField('recruiterName')}
      {textField('recruiterEmail')}
      {textField('notes')}
      {/* A reviewed link is saved as it is, and is then in the row's menu. */}
      {!prefill && textField('url')}
      {history && (
        <div className={styles.history} inert={submitting || undefined}>
          {history.editor}
        </div>
      )}

      {failure ? (
        <p className={`${styles.status} ${styles.failure}`} role="alert">
          {failure}
        </p>
      ) : savingLine ? (
        <p className={styles.status} role="status">
          {savingLine}
        </p>
      ) : null}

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
          title={editing ? 'Discard your changes?' : prefill ? 'Discard your edits?' : 'Discard this application?'}
          message={
            editing
              ? 'The edits you’ve made won’t be saved.'
              : prefill
                ? 'Your changes will be lost. The autofill row stays, to review later.'
                : 'What you’ve entered so far will be lost.'
          }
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
    </form>
  )

  const submitLabel = editing ? 'Save changes' : 'Add application'
  const actions = (
    <div className={`${styles.actions} ${styles[`${layout}Actions`]}`}>
      <button type="button" className={`btn ${styles.cancel}`} onClick={requestCancel} disabled={submitting}>
        {prefill ? 'Review later' : 'Cancel'}
      </button>
      <button type="submit" form={formId} className={`btn btn-primary ${styles.submit}`} aria-disabled={submitting || undefined}>
        {submitting ? (
          <>
            <span className="spinner" aria-hidden="true" />
            {editing ? 'Saving…' : 'Adding…'}
          </>
        ) : failure ? (
          'Retry'
        ) : (
          submitLabel
        )}
      </button>
    </div>
  )

  return <>{children({ fields, actions, requestCancel })}</>
}
