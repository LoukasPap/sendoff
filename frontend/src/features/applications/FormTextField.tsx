import { FIELD_LABELS, type FieldKey } from '../../domain/types'
import { AiMark } from './AiMark'
import styles from './ApplicationForm.module.css'

/** The salary has its own inputs, see SalaryRangeInputs. The recruiter column is two fields here. */
export type TextField = Exclude<FieldKey, 'status' | 'dateApplied' | 'salary' | 'recruiter'> | 'recruiterName' | 'recruiterEmail' | 'url'

const LABELS: Record<TextField, string> = {
  ...FIELD_LABELS,
  recruiterName: 'Recruiter name',
  recruiterEmail: 'Recruiter email',
  url: 'Job link',
}

const PLACEHOLDERS: Record<TextField, string> = {
  role: 'e.g. Product Designer',
  company: 'e.g. Notion',
  foundAt: 'Where you found it',
  recruiterName: 'e.g. Jordan Lee',
  recruiterEmail: 'name@company.com',
  notes: 'Anything worth remembering',
  url: 'https://',
}

const REQUIRED: readonly TextField[] = ['role', 'company']

interface FormTextFieldProps {
  field: TextField
  id: string
  value: string
  error?: string
  /** Adding: required fields get a `*`. */
  showRequired: boolean
  /** Editing: the value differs from the saved one. */
  edited: boolean
  readOnly: boolean
  /** The AI filled the value, and it hasn't been edited since. */
  ai?: boolean
  className?: string
  onChange: (value: string) => void
}

/** One labelled text field of ApplicationForm: an input, or a textarea for notes. */
export function FormTextField({ field, id, value, error, showRequired, edited, readOnly, ai, className = '', onChange }: FormTextFieldProps) {
  const errorId = `${id}-error`
  const required = REQUIRED.includes(field)
  const common = {
    id,
    value,
    placeholder: PLACEHOLDERS[field],
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
    'aria-required': required || undefined,
    readOnly,
    'data-draft': field,
    className: `${styles.control} ${field === 'notes' ? styles.textarea : ''} ${edited ? styles.edited : ''} ${error ? styles.invalid : ''}`,
  }
  return (
    <div className={`${styles.field} ${className}`}>
      <div className={styles.labelRow}>
        <label htmlFor={id} className={styles.label}>
          {LABELS[field]}
          {showRequired && required && ' *'}
        </label>
        {ai && <AiMark />}
      </div>
      {field === 'notes' ? (
        <textarea {...common} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <input
          {...common}
          type={field === 'url' ? 'url' : 'text'}
          inputMode={field === 'url' ? 'url' : field === 'recruiterEmail' ? 'email' : 'text'}
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  )
}
