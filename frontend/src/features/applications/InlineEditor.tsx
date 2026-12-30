import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { validateField } from '../../domain/validation'
import type { FieldKey, FieldValue } from '../../domain/types'
import { FloatingError } from './FloatingError'
import styles from './InlineEditor.module.css'

export type EditorExit = 'enter' | 'tab' | 'shift-tab' | 'blur'

interface InlineEditorProps {
  field: Exclude<FieldKey, 'status' | 'dateApplied' | 'salary' | 'recruiter'>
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
  notes: 'Notes',
}

/**
 * Edits a cell where it is: the text keeps the cell's own look, and only the cell's background
 * marks it as being edited. Notes may have several lines, so they use a text area that grows with
 * the text (the row grows with it); Shift+Enter adds a line there, Enter saves like in every other cell.
 */
export function InlineEditor({ field, initialValue, label, onCommit, onCancel, compact }: InlineEditorProps) {
  const [value, setValue] = useState(initialValue)
  const [error, setError] = useState<string | null>(null)
  const controlRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const finished = useRef(false)
  const errorId = useId()
  const multiline = field === 'notes'

  useEffect(() => {
    const el = controlRef.current
    if (!el) return
    el.focus()
    if (multiline) el.setSelectionRange(el.value.length, el.value.length)
    else el.select()
  }, [multiline])

  // The text area is as tall as its text; a short note sits in the middle of the 60px cell.
  useLayoutEffect(() => {
    const el = controlRef.current
    if (!el || !multiline) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value, multiline])

  function commit(exit: EditorExit) {
    if (finished.current) return
    const result = validateField(field, value)
    if (!result.ok) {
      setError(result.message)
      if (exit !== 'blur') controlRef.current?.focus()
      return
    }
    finished.current = true
    onCommit(result.value, exit)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      finished.current = true
      onCancel()
    } else if (event.key === 'Enter') {
      // A line break in Notes: Shift+Enter. Anything else saves.
      if (multiline && event.shiftKey) return
      event.preventDefault()
      commit('enter')
    } else if (event.key === 'Tab') {
      event.preventDefault()
      commit(event.shiftKey ? 'shift-tab' : 'tab')
    }
  }

  const shared = {
    value,
    className: `${styles.control} ${error ? styles.invalid : ''}`,
    'aria-label': label,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
    placeholder: PLACEHOLDERS[field],
    autoComplete: 'off',
    onChange: (event: { target: { value: string } }) => {
      setValue(event.target.value)
      setError(null)
    },
    onKeyDown: handleKeyDown,
    onBlur: () => commit('blur'),
  }

  return (
    <div className={`${styles.editor} ${compact ? styles.compact : ''} ${multiline ? styles.multiline : ''}`}>
      {multiline ? (
        <textarea ref={controlRef} rows={1} {...shared} />
      ) : (
        <input ref={controlRef} type="text" inputMode="text" {...shared} />
      )}
      {error && (
        <FloatingError anchor={controlRef} id={errorId} role="alert">
          {error}
        </FloatingError>
      )}
    </div>
  )
}
