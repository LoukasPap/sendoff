import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { MAX_TEXT_LENGTH, MAX_URL_LENGTH, type AutofillInput } from '../../domain/autofill'
import { validateLink } from '../../domain/validation'
import styles from './AutofillPopover.module.css'

type Tab = 'url' | 'text'

const TABS: { id: Tab; label: string }[] = [
  { id: 'url', label: 'Paste URL' },
  { id: 'text', label: 'Paste Description' },
]

interface AutofillPopoverProps {
  anchor: HTMLElement
  /** Adding a description to a row whose link failed: only that is asked for. */
  descriptionOnly: boolean
  onSubmit: (input: AutofillInput) => void
  onClose: (restoreFocus: boolean) => void
}

const GAP = 8

/** Under its button, or above it when there is more room there (the mobile add button). */
function place(anchor: HTMLElement, width: number, height: number) {
  const rect = anchor.getBoundingClientRect()
  const below = window.innerHeight - rect.bottom
  const above = below < height + GAP * 2 && rect.top > below
  return {
    top: above ? Math.max(GAP, rect.top - height - GAP) : rect.bottom + GAP,
    left: Math.max(GAP, Math.min(rect.right - width, window.innerWidth - width - GAP)),
  }
}

/** The small panel that takes a job link or description. */
export function AutofillPopover({ anchor, descriptionOnly, onSubmit, onClose }: AutofillPopoverProps) {
  const id = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<Tab>(descriptionOnly ? 'text' : 'url')
  const [values, setValues] = useState({ url: '', text: '' })
  const [error, setError] = useState<string | null>(null)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useLayoutEffect(() => {
    function update() {
      const panel = panelRef.current
      if (!panel) return
      // The layout changed under it (a resize across breakpoints): its button is gone.
      if (!anchor.isConnected) closeRef.current(false)
      else setPosition(place(anchor, panel.offsetWidth, panel.offsetHeight))
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [anchor, tab, error])

  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>('input, textarea')?.focus()
  }, [])

  useEffect(() => {
    function outside(event: MouseEvent) {
      const target = event.target as Node
      if (!panelRef.current?.contains(target) && !anchor.contains(target)) closeRef.current(false)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [anchor])

  function pick(next: Tab, focus = false) {
    setTab(next)
    setError(null)
    if (focus) document.getElementById(`${id}-tab-${next}`)?.focus()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    onClose(true)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const value = values[tab].trim()
    let problem: string | null = null
    if (!value) problem = tab === 'url' ? 'Paste the job’s link.' : 'Paste the job’s description.'
    else if (tab === 'url') {
      const link = validateLink(value)
      if (!link.ok) problem = link.message
      else if (value.length > MAX_URL_LENGTH) problem = 'That link is too long.'
    } else if (value.length > MAX_TEXT_LENGTH) problem = 'That’s too long. Paste just the job posting.'
    setError(problem)
    if (!problem) onSubmit(tab === 'url' ? { url: value } : { text: value })
  }

  const common = {
    id: `${id}-input`,
    className: `${styles.control} ${error ? styles.invalid : ''}`,
    value: values[tab],
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
  }
  const change = (value: string) => {
    setValues((current) => ({ ...current, [tab]: value }))
    setError(null)
  }

  return createPortal(
    <div ref={panelRef} className={styles.popover} style={position} role="dialog" aria-labelledby={`${id}-title`} onKeyDown={handleKeyDown}>
      <h2 id={`${id}-title`} className={descriptionOnly ? styles.title : 'sr-only'}>
        {descriptionOnly ? 'Paste the job’s description' : 'Fill from link'}
      </h2>
      {!descriptionOnly && (
        <div className={styles.tabs} role="tablist" aria-label="What to paste">
          {TABS.map(({ id: key, label }) => (
            <button
              key={key}
              id={`${id}-tab-${key}`}
              type="button"
              role="tab"
              className={styles.tab}
              aria-selected={tab === key}
              aria-controls={`${id}-panel`}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => pick(key)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') pick(key === 'url' ? 'text' : 'url', true)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <form id={`${id}-panel`} className={styles.form} noValidate onSubmit={submit} role={descriptionOnly ? undefined : 'tabpanel'}>
        <label htmlFor={`${id}-input`} className="sr-only">
          {tab === 'url' ? 'Job link' : 'Job description'}
        </label>
        {tab === 'url' ? (
          <input {...common} type="url" inputMode="url" autoComplete="off" placeholder="https://" onChange={(event) => change(event.target.value)} />
        ) : (
          <textarea {...common} placeholder="Paste the whole job posting" onChange={(event) => change(event.target.value)} />
        )}
        {error && (
          <p id={`${id}-error`} className={styles.error} role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={`btn btn-primary ${styles.submit}`}>
          Fill application
        </button>
      </form>
    </div>,
    document.body,
  )
}
