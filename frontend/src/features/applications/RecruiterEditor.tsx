import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { validateRecruiter } from '../../domain/validation'
import type { RecruiterContact } from '../../domain/types'
import { FloatingError } from './FloatingError'
import type { EditorExit } from './InlineEditor'
import styles from './RecruiterEditor.module.css'

type Part = keyof RecruiterContact

interface RecruiterEditorProps {
  initialValue: RecruiterContact
  /** Names the inputs for screen readers, e.g. "Product Designer at Notion". */
  subject: string
  onCommit: (value: RecruiterContact, exit: EditorExit) => void
  onCancel: () => void
  /** Tablet rows: the editor floats over the row instead of filling a table cell. */
  compact?: boolean
}

const PARTS: { part: Part; word: string; placeholder: string }[] = [
  { part: 'recruiterName', word: 'name', placeholder: 'Name' },
  { part: 'recruiterEmail', word: 'email', placeholder: 'Email' },
]

/**
 * Edits the recruiter cell in place: the name, and the email under it. Like the salary editor, Tab
 * moves from one to the other and leaves the editor after the last; Enter saves, Esc cancels, and
 * moving focus out of both saves.
 */
export function RecruiterEditor({ initialValue, subject, onCommit, onCancel, compact }: RecruiterEditorProps) {
  const [value, setValue] = useState(initialValue)
  const [errors, setErrors] = useState<Partial<Record<Part, string>>>({})
  const rootRef = useRef<HTMLDivElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const refs = { recruiterName: nameRef, recruiterEmail: emailRef }
  const finished = useRef(false)
  const id = useId()

  useEffect(() => {
    const el = nameRef.current
    if (!el) return
    el.focus()
    el.select()
  }, [])

  function commit(exit: EditorExit) {
    if (finished.current) return
    const result = validateRecruiter(value.recruiterName, value.recruiterEmail)
    if (!result.ok) {
      setErrors(result.errors)
      if (exit !== 'blur') refs[result.errors.recruiterName ? 'recruiterName' : 'recruiterEmail'].current?.focus()
      return
    }
    finished.current = true
    onCommit(result.value, exit)
  }

  function handleKeyDown(part: Part, event: KeyboardEvent<HTMLInputElement>) {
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
      const leaving = part === 'recruiterName' ? event.shiftKey : !event.shiftKey
      event.preventDefault()
      if (leaving) {
        commit(event.shiftKey ? 'shift-tab' : 'tab')
      } else {
        const other = refs[part === 'recruiterName' ? 'recruiterEmail' : 'recruiterName'].current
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
    <div ref={rootRef} className={`${styles.editor} ${compact ? styles.compact : ''}`} onBlur={handleBlur}>
      {PARTS.map(({ part, word, placeholder }) => (
        <input
          key={part}
          ref={refs[part]}
          type="text"
          inputMode={part === 'recruiterEmail' ? 'email' : 'text'}
          className={styles.control}
          value={value[part]}
          placeholder={placeholder}
          autoComplete="off"
          aria-label={`Recruiter ${word}, ${subject}`}
          aria-invalid={errors[part] ? true : undefined}
          aria-describedby={errors[part] ? `${id}-${part}` : undefined}
          onChange={(event) => {
            setValue({ ...value, [part]: event.target.value })
            setErrors({})
          }}
          onKeyDown={(event) => handleKeyDown(part, event)}
        />
      ))}
      {PARTS.map(({ part }) =>
        errors[part] ? (
          <FloatingError key={part} anchor={rootRef} id={`${id}-${part}`} role="alert">
            {errors[part]}
          </FloatingError>
        ) : null,
      )}
    </div>
  )
}
