import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import type { StatusOption } from '../../domain/statusHistory'
import { STATUSES, type Status } from '../../domain/types'
import { Icon } from '../../ui/Icon'
import { StatusBadge } from './StatusBadge'
import styles from './StatusSelect.module.css'

export type CloseReason = 'select' | 'escape' | 'outside' | 'tab'

const ALL_OPTIONS: StatusOption[] = STATUSES.map((status) => ({ status }))

interface StatusSelectProps {
  value: Status
  open: boolean
  onOpen: () => void
  onClose: (reason: CloseReason) => void
  onSelect: (status: Status) => void
  /** Accessible name of the control, e.g. "Status, Product Designer at Notion". */
  label: string
  /** `field` is the compact control inside a status history step. */
  variant?: 'cell' | 'input' | 'field'
  /** The choices, in order; a disabled one shows why. Defaults to every status. */
  options?: StatusOption[]
  /** Hook for programmatic focus: `data-cell` in the table, `data-draft` in the draft row. */
  dataAttr?: Record<string, string>
  disabled?: boolean
}

export function StatusSelect({
  value,
  open,
  onOpen,
  onClose,
  onSelect,
  label,
  variant = 'cell',
  options = ALL_OPTIONS,
  dataAttr,
  disabled,
}: StatusSelectProps) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const listboxId = useId()

  function close(reason: CloseReason) {
    onClose(reason)
    if (reason !== 'outside') anchor?.focus()
  }

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className={`${styles.trigger} ${variant === 'cell' ? '' : styles[variant]} ${open ? styles.open : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={`${label}: ${value}`}
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (disabled) return
          if (open) close('escape')
          else onOpen()
        }}
        {...dataAttr}
      >
        {variant === 'field' ? <span className={styles.plain}>{value}</span> : <StatusBadge status={value} />}
        <Icon name="chevron-down" className={styles.chevron} />
      </button>
      {open &&
        anchor &&
        createPortal(
          <StatusMenu id={listboxId} anchor={anchor} value={value} options={options} label={label} onSelect={onSelect} onClose={close} />,
          document.body,
        )}
    </>
  )
}

/** Places the list under the trigger, or above it when there is no room below. */
function place(anchor: HTMLElement, height: number) {
  const rect = anchor.getBoundingClientRect()
  const flip = window.innerHeight - rect.bottom < height + 12 && rect.top > height + 12
  const minWidth = Math.max(rect.width, 176)
  return {
    top: flip ? rect.top - height - 4 : rect.bottom + 4,
    left: Math.max(8, Math.min(rect.left, window.innerWidth - minWidth - 8)),
    minWidth,
  }
}

interface StatusMenuProps {
  id: string
  anchor: HTMLElement
  /** The current status, checked in the list; null when picking a status for a new step. */
  value: Status | null
  options: StatusOption[]
  label: string
  onSelect: (status: Status) => void
  onClose: (reason: CloseReason) => void
}

/**
 * The status listbox, placed by `anchor`. Disabled options stay reachable so their reason
 * can be read, but can't be chosen. Render it in a portal.
 */
export function StatusMenu({ id, anchor, value, options, label, onSelect, onClose }: StatusMenuProps) {
  const listRef = useRef<HTMLUListElement>(null)
  const [active, setActive] = useState(() => {
    const current = options.findIndex((option) => option.status === value)
    return current >= 0 ? current : Math.max(0, options.findIndex((option) => !option.disabledReason))
  })
  const [position, setPosition] = useState(() => place(anchor, 176))

  useLayoutEffect(() => {
    function update() {
      setPosition(place(anchor, listRef.current?.offsetHeight ?? 176))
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
    listRef.current?.focus()
  }, [])

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node
      if (listRef.current?.contains(target) || anchor.contains(target)) return
      onClose('outside')
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [anchor, onClose])

  function choose(option: StatusOption) {
    if (option.disabledReason) return
    onSelect(option.status)
    onClose('select')
  }

  function handleKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        setActive((index) => (index + 1) % options.length)
        break
      case 'ArrowUp':
        event.preventDefault()
        setActive((index) => (index - 1 + options.length) % options.length)
        break
      case 'Home':
        event.preventDefault()
        setActive(0)
        break
      case 'End':
        event.preventDefault()
        setActive(options.length - 1)
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        choose(options[active])
        break
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        onClose('escape')
        break
      case 'Tab':
        event.preventDefault()
        onClose('tab')
        break
      default: {
        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return
        const match = options.findIndex((option) => option.status.toLowerCase().startsWith(event.key.toLowerCase()))
        if (match >= 0) setActive(match)
      }
    }
  }

  return (
    <ul
      ref={listRef}
      id={id}
      className={styles.menu}
      style={position}
      role="listbox"
      tabIndex={-1}
      aria-label={label}
      aria-activedescendant={`${id}-${active}`}
      onKeyDown={handleKeyDown}
    >
      {options.map((option, index) => (
        <li
          key={option.status}
          id={`${id}-${index}`}
          role="option"
          aria-selected={option.status === value}
          aria-disabled={option.disabledReason ? true : undefined}
          title={option.disabledReason}
          className={`${styles.option} ${index === active ? styles.active : ''} ${option.disabledReason ? styles.disabled : ''}`}
          onMouseEnter={() => setActive(index)}
          onClick={() => choose(option)}
        >
          <span className={styles.optionMain}>
            <StatusBadge status={option.status} />
            {option.disabledReason && <span className={styles.reason}>{option.disabledReason}</span>}
          </span>
          {option.status === value && <Icon name="option-check" className={styles.check} />}
        </li>
      ))}
    </ul>
  )
}
