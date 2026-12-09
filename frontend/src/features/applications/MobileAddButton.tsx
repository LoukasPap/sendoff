import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Icon } from '../../ui/Icon'
import styles from './MobileAddButton.module.css'

interface MobileAddButtonProps {
  onAdd: () => void
  /** Gets the add button, which the autofill popover hangs from. Without it there is no autofill. */
  onFill?: (anchor: HTMLElement) => void
}

/** Mobile: the floating add button. With autofill it offers both ways of adding. */
export function MobileAddButton({ onAdd, onFill }: MobileAddButtonProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    function outside(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [open])

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const index = items.indexOf(document.activeElement as HTMLElement)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault()
      setOpen(false)
      buttonRef.current?.focus()
    }
  }

  return (
    <div ref={rootRef}>
      {open && (
        <div className={styles.menu} role="menu" aria-label="Add application" onKeyDown={handleKeyDown}>
          <button
            type="button"
            role="menuitem"
            className={styles.item}
            onClick={() => {
              setOpen(false)
              onAdd()
            }}
          >
            <Icon name="pencil" />
            Add manually
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.item}
            onClick={() => {
              setOpen(false)
              onFill!(buttonRef.current!)
            }}
          >
            <Icon name="link" />
            Fill from link
          </button>
        </div>
      )}
      <button
        ref={buttonRef}
        type="button"
        className={styles.fab}
        onClick={() => (onFill ? setOpen((value) => !value) : onAdd())}
        aria-label="Add application"
        aria-haspopup={onFill ? 'menu' : undefined}
        aria-expanded={onFill ? open : undefined}
        data-add-button
        data-autofill-button
      >
        <Icon name="plus-large" tint />
      </button>
    </div>
  )
}
