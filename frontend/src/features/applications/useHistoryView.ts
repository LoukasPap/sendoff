import { useCallback, useRef, useState } from 'react'
import { focusWhenReady } from '../../lib/focus'
import { focusCell } from './useCellEditing'

/**
 * An opened status history; `n` counts openings so a reopened history starts fresh.
 * `editApplied` opens it with the Applied step's date ready to change.
 */
export interface HistoryView {
  id: string
  n: number
  editApplied?: boolean
}

/** What to open after the history is closed or switched: an application's id, or nothing. */
interface HistoryTarget {
  next: string | null
  editApplied?: boolean
}

/**
 * Which status history is open under the table, which one is playing its closing animation,
 * and the question asked before unsaved history changes would be lost.
 */
export function useHistoryView() {
  const [open, setOpen] = useState<HistoryView | null>(null)
  /** The history playing its closing animation, kept on screen until it ends. */
  const [closing, setClosing] = useState<HistoryView | null>(null)
  const opens = useRef(0)
  const openId = open?.id ?? null
  /** Set while unsaved history changes would be lost: `next` is the row to open after. */
  const [discarding, setDiscarding] = useState<HistoryTarget | null>(null)
  const dirty = useRef(false)
  const trackDirty = useCallback((value: boolean) => {
    dirty.current = value
  }, [])

  function show({ next, editApplied = false }: HistoryTarget) {
    const previous = open
    dirty.current = false
    const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setClosing(previous && animate ? previous : null)
    if (next) {
      opens.current += 1
      setOpen({ id: next, n: opens.current, editApplied })
      if (editApplied) focusWhenReady(`#history-${next} [data-step-date]`)
    } else {
      setOpen(null)
    }
    if (next === null && previous) focusCell(previous.id, 'status')
  }

  /** Opens, switches or closes the history, asking first when that would lose changes. */
  function request(target: HistoryTarget) {
    if (openId && dirty.current) setDiscarding(target)
    else show(target)
  }

  return {
    open,
    closing,
    openId,
    discarding,
    trackDirty,
    show,
    request,
    toggle: (id: string) => request({ next: openId === id ? null : id }),
    close: () => request({ next: null }),
    /** From the "Date applied" cell: the history, with the Applied step's date ready to change. */
    editDateApplied(id: string) {
      if (openId === id) focusWhenReady(`#history-${id} [data-step-edit]`)
      else request({ next: id, editApplied: true })
    },
    finishClosing: (view: HistoryView) => setClosing((current) => (current === view ? null : current)),
    confirmDiscard() {
      const target = discarding
      setDiscarding(null)
      if (target) show(target)
    },
    keepEditing() {
      setDiscarding(null)
      focusWhenReady(`#history-${openId} button`)
    },
  }
}
