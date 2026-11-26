import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../../ui/Icon'
import styles from './RowActions.module.css'

export type RowMenuAction = 'archive' | 'delete'

interface RowActionsProps {
  /** Names the record in labels, e.g. "Product Designer at Notion". */
  label: string
  open: boolean
  busy: boolean
  /** Hook for programmatic focus, e.g. after the menu's action is cancelled. */
  dataAttr?: Record<string, string>
  onOpen: () => void
  onClose: () => void
  onSelect: (action: RowMenuAction) => void
}

const ITEMS: { action: RowMenuAction; label: string; icon: 'archive' | 'trash' }[] = [
  { action: 'archive', label: 'Archive', icon: 'archive' },
  { action: 'delete', label: 'Delete', icon: 'trash' },
]

const MENU_WIDTH = 180
const MENU_HEIGHT = 88

/** Right-aligns the menu under its trigger, flipping above it near the bottom of the viewport. */
function place(anchor: HTMLElement, width: number, height: number) {
  const rect = anchor.getBoundingClientRect()
  const flip = window.innerHeight - rect.bottom < height + 12 && rect.top > height + 12
  return {
    top: flip ? rect.top - height - 4 : rect.bottom + 4,
    left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
  }
}

/** The ⋮ button at the end of a saved row and the menu it opens. */
export function RowActions({ label, open, busy, dataAttr, onOpen, onClose, onSelect }: RowActionsProps) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const menuId = useId()

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className={`${styles.trigger} ${open ? styles.open : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Actions for ${label}`}
        aria-disabled={busy || undefined}
        onClick={() => {
          if (busy) return
          if (open) onClose()
          else onOpen()
        }}
        {...dataAttr}
      >
        <Icon name="more" />
      </button>
      {open &&
        anchor &&
        createPortal(
          <Menu
            id={menuId}
            anchor={anchor}
            label={`${label} actions`}
            onSelect={(action) => {
              onClose()
              onSelect(action)
            }}
            onClose={(restoreFocus) => {
              onClose()
              if (restoreFocus) anchor.focus()
            }}
          />,
          document.body,
        )}
    </>
  )
}

interface MenuProps {
  id: string
  anchor: HTMLElement
  label: string
  onSelect: (action: RowMenuAction) => void
  onClose: (restoreFocus: boolean) => void
}

function Menu({ id, anchor, label, onSelect, onClose }: MenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [position, setPosition] = useState(() => place(anchor, MENU_WIDTH, MENU_HEIGHT))

  useLayoutEffect(() => {
    function update() {
      setPosition(place(anchor, menuRef.current?.offsetWidth ?? MENU_WIDTH, menuRef.current?.offsetHeight ?? MENU_HEIGHT))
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
    itemRefs.current[0]?.focus()
  }, [])

  // Only one menu is ever mounted, so opening another row's menu unmounts this one; a
  // press outside it (including on another trigger) just closes it.
  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node
      if (menuRef.current?.contains(target) || anchor.contains(target)) return
      onClose(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [anchor, onClose])

  function move(to: number) {
    itemRefs.current[(to + ITEMS.length) % ITEMS.length]?.focus()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = itemRefs.current.findIndex((item) => item === document.activeElement)
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        move(index + 1)
        break
      case 'ArrowUp':
        event.preventDefault()
        move(index - 1)
        break
      case 'Home':
        event.preventDefault()
        move(0)
        break
      case 'End':
        event.preventDefault()
        move(ITEMS.length - 1)
        break
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        onClose(true)
        break
      case 'Tab':
        onClose(true)
        break
    }
  }

  return (
    <div
      ref={menuRef}
      id={id}
      className={styles.menu}
      style={position}
      role="menu"
      aria-label={label}
      onKeyDown={handleKeyDown}
    >
      {ITEMS.map((item, index) => (
        <button
          key={item.action}
          ref={(node) => {
            itemRefs.current[index] = node
          }}
          type="button"
          role="menuitem"
          className={`${styles.item} ${item.action === 'delete' ? styles.destructive : ''}`}
          onClick={() => onSelect(item.action)}
        >
          <Icon name={item.icon} />
          {item.label}
        </button>
      ))}
    </div>
  )
}
