import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FOCUSABLE, trapTab } from '../lib/focusTrap'
import styles from './Modal.module.css'

interface ModalProps {
  title: string
  description?: string
  onClose: () => void
  children?: ReactNode
  footer: ReactNode
  /** Selector, inside the dialog, of the element that receives focus on open. */
  initialFocus?: string
  width?: number
}

/** Modal dialog with a focus trap and Escape/backdrop dismissal. Callers restore focus on close. */
export function Modal({ title, description, onClose, children, footer, initialFocus, width = 360 }: ModalProps) {
  const titleId = useId()
  const descriptionId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const initialFocusRef = useRef(initialFocus)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const selector = initialFocusRef.current
    const target = (selector && dialog.querySelector<HTMLElement>(selector)) || dialog.querySelector<HTMLElement>(FOCUSABLE)
    target?.focus()
  }, [])

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    trapTab(event, dialogRef.current)
  }

  return createPortal(
    <div
      className={styles.backdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        style={{ width }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        onKeyDown={handleKeyDown}
      >
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          {description && (
            <p id={descriptionId} className={styles.description}>
              {description}
            </p>
          )}
        </div>
        {children && <div className={styles.content}>{children}</div>}
        <div className={styles.footer}>{footer}</div>
      </div>
    </div>,
    document.body,
  )
}
