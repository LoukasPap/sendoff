import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { validateField } from '../../domain/validation'
import type { FieldValue } from '../../domain/types'
import type { EditorExit } from './InlineEditor'
import styles from './NotesEditor.module.css'

interface NotesEditorProps {
  /** The Notes cell the editor floats over. Its row keeps its height while the editor is open. */
  anchor: HTMLElement
  initialValue: string
  /** Accessible name, e.g. "Notes, Product Designer at Notion". */
  label: string
  onCommit: (value: FieldValue, exit: EditorExit) => void
  onCancel: () => void
}

// Matches the design: the layer starts 8px inside the cell and 7px above it.
const INSET_X = 8
const OFFSET_Y = -7
const MIN_WIDTH = 280
const MAX_TEXT_HEIGHT = 220

function measure(anchor: HTMLElement) {
  const rect = anchor.getBoundingClientRect()
  return {
    top: rect.top + OFFSET_Y,
    left: rect.left + INSET_X,
    width: Math.max(rect.width - INSET_X * 2, Math.min(MIN_WIDTH, window.innerWidth - 16)),
  }
}

/**
 * Floating editor for Notes. It sits in a layer above the neighbouring cells and rows, so
 * a long note never pushes the table down. Enter adds a line; Ctrl/Cmd+Enter saves; clicking
 * away saves; Escape discards.
 */
export function NotesEditor({ anchor, initialValue, label, onCommit, onCancel }: NotesEditorProps) {
  const [value, setValue] = useState(initialValue)
  const [error, setError] = useState<string | null>(null)
  const [box, setBox] = useState(() => measure(anchor))
  const textRef = useRef<HTMLTextAreaElement>(null)
  const finished = useRef(false)
  const errorId = useId()
  const hintId = useId()

  // Follow the cell through scrolling, resizing and layout shifts (for example a banner closing).
  useLayoutEffect(() => {
    let frame = 0
    function track() {
      setBox((current) => {
        const next = measure(anchor)
        return next.top === current.top && next.left === current.left && next.width === current.width ? current : next
      })
      frame = window.requestAnimationFrame(track)
    }
    track()
    return () => window.cancelAnimationFrame(frame)
  }, [anchor])

  useEffect(() => {
    const el = textRef.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  // The text area is as tall as its content; the layer centres it, so short notes sit in the middle.
  useLayoutEffect(() => {
    const el = textRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXT_HEIGHT)}px`
  }, [value, box.width])

  function commit(exit: EditorExit) {
    if (finished.current) return
    const result = validateField('notes', value)
    if (!result.ok) {
      setError(result.message)
      if (exit !== 'blur') textRef.current?.focus()
      return
    }
    finished.current = true
    onCommit(result.value, exit)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      finished.current = true
      onCancel()
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      commit('enter')
    } else if (event.key === 'Tab') {
      event.preventDefault()
      commit(event.shiftKey ? 'shift-tab' : 'tab')
    }
    // A plain Enter is left alone so it inserts a line break.
  }

  // Pressing on the layer's padding must not blur the text area, or it would count as clicking away.
  function keepFocus(event: MouseEvent<HTMLDivElement>) {
    if (event.target === textRef.current) return
    event.preventDefault()
    textRef.current?.focus()
  }

  return createPortal(
    <div
      className={`${styles.layer} ${error ? styles.invalid : ''}`}
      style={box}
      onMouseDown={keepFocus}
      data-notes-editor
    >
      <textarea
        ref={textRef}
        className={styles.text}
        value={value}
        rows={1}
        placeholder="Notes"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${errorId} ${hintId}` : hintId}
        onChange={(event) => {
          setValue(event.target.value)
          setError(null)
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => commit('blur')}
      />
      <span id={hintId} className="sr-only">
        Enter adds a new line. Control or Command plus Enter saves. Escape discards your changes.
      </span>
      {error && (
        <p id={errorId} className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>,
    document.body,
  )
}
