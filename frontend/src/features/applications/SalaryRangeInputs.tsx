import { Fragment, useRef, type KeyboardEvent, type Ref } from 'react'
import { useAnchoredTip } from '../../ui/useCursorTip'
import { FloatingError } from './FloatingError'
import styles from './SalaryRangeInputs.module.css'

export type SalaryEnd = 'salary' | 'salaryMax'

/**
 * Where the inputs are used, which sets their size (see the Figma "Salary range inputs"):
 * `editor` and `editorTablet` replace the salary cell on desktop and tablet, `draft` is the
 * desktop add row, `card` and `sheet` are the tablet and mobile forms.
 */
export type SalaryRangeSize = 'editor' | 'editorTablet' | 'draft' | 'card' | 'sheet'

interface SalaryRangeInputsProps {
  size: SalaryRangeSize
  min: string
  max: string
  onChange: (end: SalaryEnd, value: string) => void
  /** Used to build the ids the error messages are linked by. */
  idPrefix: string
  /** Names the inputs for screen readers, e.g. "Product Designer at Notion" or "new application". */
  subject: string
  errors?: Partial<Record<SalaryEnd, string>>
  /** Editing a saved record: the end differs from the saved one. */
  edited?: Partial<Record<SalaryEnd, boolean>>
  readOnly?: boolean
  /** Marks the inputs `data-draft="salary"` / `"salaryMax"`, so a form can focus the first invalid one. */
  dataDraft?: boolean
  inputRefs?: Partial<Record<SalaryEnd, Ref<HTMLInputElement>>>
  onKeyDown?: (end: SalaryEnd, event: KeyboardEvent<HTMLInputElement>) => void
}

const ENDS: { end: SalaryEnd; word: string; placeholder: string }[] = [
  { end: 'salary', word: 'minimum', placeholder: 'Min' },
  { end: 'salaryMax', word: 'maximum', placeholder: 'Max' },
]

/** The two ends of a salary range: a minimum, and an optional maximum. */
export function SalaryRangeInputs({
  size,
  min,
  max,
  onChange,
  idPrefix,
  subject,
  errors = {},
  edited = {},
  readOnly,
  dataDraft,
  inputRefs = {},
  onKeyDown,
}: SalaryRangeInputsProps) {
  const values = { salary: min, salaryMax: max }
  const rootRef = useRef<HTMLDivElement>(null)
  // The editors and the add row draw the message on the page, under the inputs, so it holds no space in the table.
  const floating = size === 'editor' || size === 'editorTablet' || size === 'draft'
  const unitHint = (
    <>
      Enter salary per <em>year</em>
    </>
  )
  // The add row shows the hint under its inputs, and an error takes the same spot as the tip.
  const editing = size === 'editor' || size === 'editorTablet'
  const unitTip = useAnchoredTip(editing && !errors.salary && !errors.salaryMax ? unitHint : undefined)
  return (
    <div ref={rootRef} className={`${styles.root} ${styles[size]}`}>
      <div className={styles.group} role="group" aria-label={`Salary in € per year, ${subject}`} {...unitTip.handlers}>
        {ENDS.map(({ end, word, placeholder }, index) => {
          const error = errors[end]
          const errorId = `${idPrefix}-${end}-error`
          return (
            <Fragment key={end}>
              {index === 1 && (
                <span className={styles.separator} aria-hidden="true">
                  -
                </span>
              )}
              <div className={styles.end}>
                <input
                  ref={inputRefs[end]}
                  type="text"
                  value={values[end]}
                  className={`${styles.control} ${edited[end] ? styles.edited : ''} ${error ? styles.invalid : ''}`}
                  aria-label={`Salary ${word}, ${subject}`}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? errorId : undefined}
                  placeholder={placeholder}
                  inputMode="decimal"
                  autoComplete="off"
                  readOnly={readOnly}
                  data-draft={dataDraft ? end : undefined}
                  onChange={(event) => onChange(end, event.target.value)}
                  onKeyDown={onKeyDown && ((event) => onKeyDown(end, event))}
                />
              </div>
            </Fragment>
          )
        })}
      </div>
      {unitTip.tip}
      {/* The forms say it in their label; in the table nothing else does, and the view may be monthly. */}
      {floating && (
        <p className={styles.unit} aria-hidden="true">
          {unitHint}
        </p>
      )}
      {ENDS.map(({ end }) =>
        !errors[end] ? null : floating ? (
          <FloatingError key={end} anchor={rootRef} id={`${idPrefix}-${end}-error`} role="alert">
            {errors[end]}
          </FloatingError>
        ) : (
          <p key={end} id={`${idPrefix}-${end}-error`} className={styles.error} role="alert">
            {errors[end]}
          </p>
        ),
      )}
    </div>
  )
}
