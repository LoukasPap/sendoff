import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { validateSalaryRange } from '../../domain/validation'
import type { SalaryRange } from '../../domain/types'
import { toInputValue } from '../../lib/format'
import type { EditorExit } from './InlineEditor'
import { SalaryRangeInputs, type SalaryEnd } from './SalaryRangeInputs'
import styles from './SalaryRangeEditor.module.css'

interface SalaryRangeEditorProps {
  initialValue: SalaryRange
  /** Names the inputs for screen readers, e.g. "Product Designer at Notion". */
  subject: string
  onCommit: (value: SalaryRange, exit: EditorExit) => void
  onCancel: () => void
  /** Tablet rows: the editor floats over the row instead of filling a table cell. */
  compact?: boolean
}

/**
 * Edits the salary cell in place: a minimum and an optional maximum. Tab moves from one to the
 * other and leaves the editor after the last; Enter saves, Esc cancels, and so does moving focus
 * out of both. It floats over the cell, so the row keeps its height.
 */
export function SalaryRangeEditor({ initialValue, subject, onCommit, onCancel, compact }: SalaryRangeEditorProps) {
  const [min, setMin] = useState(toInputValue(initialValue.salary))
  const [max, setMax] = useState(toInputValue(initialValue.salaryMax))
  const [errors, setErrors] = useState<Partial<Record<SalaryEnd, string>>>({})
  const minRef = useRef<HTMLInputElement>(null)
  const maxRef = useRef<HTMLInputElement>(null)
  const refs = { salary: minRef, salaryMax: maxRef }
  const finished = useRef(false)
  const id = useId()

  useEffect(() => {
    const el = minRef.current
    if (!el) return
    el.focus()
    el.select()
  }, [])

  function commit(exit: EditorExit) {
    if (finished.current) return
    const result = validateSalaryRange(min, max)
    if (!result.ok) {
      setErrors(result.errors)
      if (exit !== 'blur') refs[result.errors.salary ? 'salary' : 'salaryMax'].current?.focus()
      return
    }
    finished.current = true
    onCommit(result.value, exit)
  }

  function handleKeyDown(end: SalaryEnd, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      finished.current = true
      onCancel()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      commit('enter')
    } else if (event.key === 'Tab') {
      // Between the two inputs Tab stays in the editor; past either end it leaves, like any cell.
      const leaving = end === 'salary' ? event.shiftKey : !event.shiftKey
      event.preventDefault()
      if (leaving) {
        commit(event.shiftKey ? 'shift-tab' : 'tab')
      } else {
        const other = refs[end === 'salary' ? 'salaryMax' : 'salary'].current
        other?.focus()
        other?.select()
      }
    }
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget)) return
    commit('blur')
  }

  return (
    <div className={`${styles.editor} ${compact ? styles.compact : ''}`} onBlur={handleBlur}>
      <SalaryRangeInputs
        size={compact ? 'editorTablet' : 'editor'}
        min={min}
        max={max}
        idPrefix={id}
        subject={subject}
        errors={errors}
        inputRefs={refs}
        onKeyDown={handleKeyDown}
        onChange={(end, value) => {
          if (end === 'salary') setMin(value)
          else setMax(value)
          setErrors({})
        }}
      />
    </div>
  )
}
