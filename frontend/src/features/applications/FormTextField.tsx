import { FIELD_LABELS, type FieldKey } from '../../domain/types'
import styles from './ApplicationForm.module.css'

export type TextField = Exclude<FieldKey, 'status' | 'dateApplied'> | 'url'

const LABELS: Record<TextField, string> = {
  ...FIELD_LABELS,
  salary: 'Salary · EUR / year',
  url: 'Job link',
}

const PLACEHOLDERS: Record<TextField, string> = {
  role: 'e.g. Product Designer',
  company: 'e.g. Notion',
  salary: 'Yearly salary in €',
  foundAt: 'Where you found it',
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
  className?: string
  onChange: (value: string) => void
}

/** One labelled text field of ApplicationForm: an input, or a textarea for notes. */
export function FormTextField({ field, id, value, error, showRequired, edited, readOnly, className = '', onChange }: FormTextFieldProps) {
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
      <label htmlFor={id} className={styles.label}>
        {LABELS[field]}
        {showRequired && required && ' *'}
      </label>
      {field === 'notes' ? (
        <textarea {...common} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <input
          {...common}
          type={field === 'url' ? 'url' : 'text'}
          inputMode={field === 'salary' ? 'decimal' : field === 'url' ? 'url' : 'text'}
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
