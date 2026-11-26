import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import styles from './DateAppliedNote.module.css'

const WIDTH = 240
const HEIGHT = 92

/** Left-aligns the note under its cell, flipping above it near the bottom of the viewport. */
function place(anchor: HTMLElement, height: number) {
  const rect = anchor.getBoundingClientRect()
  const flip = window.innerHeight - rect.bottom < height + 12 && rect.top > height + 12
  return {
    top: flip ? rect.top - height - 4 : rect.bottom + 4,
    left: Math.max(8, Math.min(rect.left, document.documentElement.clientWidth - WIDTH - 8)),
  }
}

interface DateAppliedNoteProps {
  anchor: HTMLElement
  onOpenHistory: () => void
  /** `restoreFocus` is false when the user clicked elsewhere. */
  onClose: (restoreFocus: boolean) => void
}

/**
 * Shown when the "Date applied" cell is clicked: the date applied is the Applied step's date,
 * so it is changed in the status history, which the note opens.
 */
export function DateAppliedNote({ anchor, onOpenHistory, onClose }: DateAppliedNoteProps) {
  const noteRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const textId = useId()
  const [position, setPosition] = useState(() => place(anchor, HEIGHT))

  useLayoutEffect(() => {
    function update() {
      setPosition(place(anchor, noteRef.current?.offsetHeight ?? HEIGHT))
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [anchor])

  useEffect(() => {
    buttonRef.current?.focus()
  }, [])

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node
      if (noteRef.current?.contains(target) || anchor.contains(target)) return
      onClose(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [anchor, onClose])

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // The note has one control, so Tab, like Escape, goes back to the cell.
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      onClose(true)
    }
  }

  return createPortal(
    <div
      ref={noteRef}
      className={styles.note}
      role="dialog"
      aria-labelledby={textId}
      style={{ ...position, width: WIDTH }}
      onKeyDown={handleKeyDown}
    >
      <p id={textId} className={styles.text}>
        The date applied is the date of the Applied step. Change it in the status history.
      </p>
      <button ref={buttonRef} type="button" className="link-btn" onClick={onOpenHistory}>
        Open status history
      </button>
    </div>,
    document.body,
  )
}
