import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { validateField } from '../../domain/validation'
import type { FieldKey, FieldValue } from '../../domain/types'
import { FloatingError } from './FloatingError'
import styles from './InlineEditor.module.css'

export type EditorExit = 'enter' | 'tab' | 'shift-tab' | 'blur'

interface InlineEditorProps {
  /** Notes have their own floating editor, see NotesEditor. */
  field: Exclude<FieldKey, 'status' | 'dateApplied' | 'notes' | 'salary'>
  initialValue: string
  /** Accessible name, e.g. "Role, Product Designer at Notion". */
  label: string
  onCommit: (value: FieldValue, exit: EditorExit) => void
  onCancel: () => void
  /** Tablet rows: no cell padding around the input. */
  compact?: boolean
}

const PLACEHOLDERS: Record<InlineEditorProps['field'], string> = {
  role: 'Role',
  company: 'Company',
  foundAt: 'Where you found it',
}

export function InlineEditor({ field, initialValue, label, onCommit, onCancel, compact }: InlineEditorProps) {
  const [value, setValue] = useState(initialValue)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const finished = useRef(false)
  const errorId = useId()

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.focus()
    el.select()
  }, [])

  function commit(exit: EditorExit) {
    if (finished.current) return
    const result = validateField(field, value)
    if (!result.ok) {
      setError(result.message)
      if (exit !== 'blur') inputRef.current?.focus()
      return
    }
    finished.current = true
    onCommit(result.value, exit)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      finished.current = true
      onCancel()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      commit('enter')
    } else if (event.key === 'Tab') {
      event.preventDefault()
      commit(event.shiftKey ? 'shift-tab' : 'tab')
    }
  }

  return (
    <div className={`${styles.editor} ${compact ? styles.compact : ''}`}>
      <input
        ref={inputRef}
        type="text"
        value={value}
        className={`${styles.control} ${error ? styles.invalid : ''}`}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        placeholder={PLACEHOLDERS[field]}
        inputMode="text"
        autoComplete="off"
        onChange={(event) => {
          setValue(event.target.value)
          setError(null)
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => commit('blur')}
      />
      {error && (
        <FloatingError anchor={inputRef} id={errorId} role="alert">
          {error}
        </FloatingError>
      )}
    </div>
  )
}
