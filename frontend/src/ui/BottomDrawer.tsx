import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FOCUSABLE, trapTab } from '../lib/focusTrap'
import styles from './BottomDrawer.module.css'

interface BottomDrawerProps {
  /** Id of the element inside `heading` that names the dialog. */
  labelledBy: string
  describedBy?: string
  /** Left part of the heading row; the close button sits on its right. */
  heading: ReactNode
  closeLabel: string
  onClose: () => void
  /** Scrolls when the drawer is taller than the screen. */
  children: ReactNode
  /** Buttons pinned under the scrolling body. */
  actions?: ReactNode
  note: string
  /** Selector, inside the drawer, of the element that receives focus on open. */
  initialFocus?: string
  /**
   * Preview mode: only the heading shows, docked to the bottom, and the page behind stays usable.
   * Pass `onPeekedChange` to allow it; without it the drawer can only be dragged away.
   */
  peeked?: boolean
  onPeekedChange?: (peeked: boolean) => void
}

/** Pointer travel before a press on the heading becomes a drag rather than a click. */
const DRAG_SLOP = 6
/** Space under the heading row that stays visible in preview mode. */
const PEEK_GAP = 16
const SETTLE_MS = 240

interface Drag {
  pointerId: number
  startY: number
  /** Offset of the drawer when the press started, in px from fully open. */
  base: number
  height: number
  moved: boolean
  lastY: number
  lastTime: number
  velocity: number
}

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Mobile bottom sheet anchored to the bottom of the screen. Escape, the close button, a press on
 * the backdrop and dragging it down all call `onClose`; callers restore focus.
 *
 * Fully open it is modal. With `onPeekedChange`, dragging it part way down (or the handle button)
 * shrinks it to a preview that is not modal, so the page can be scrolled and used underneath.
 */
export function BottomDrawer({
  labelledBy,
  describedBy,
  heading,
  closeLabel,
  onClose,
  children,
  actions,
  note,
  initialFocus,
  peeked = false,
  onPeekedChange,
}: BottomDrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null)
  const headingRowRef = useRef<HTMLDivElement>(null)
  const handleRef = useRef<HTMLButtonElement>(null)
  const initialFocusRef = useRef(initialFocus)
  const dragRef = useRef<Drag | null>(null)
  const suppressClickRef = useRef(false)
  const [offset, setOffset] = useState<number | null>(null)
  const [closing, setClosing] = useState(false)
  const [peekHeight, setPeekHeight] = useState(120)
  const peekable = Boolean(onPeekedChange)
  const modal = !peeked

  function focusInitial() {
    const drawer = drawerRef.current
    if (!drawer) return
    const selector = initialFocusRef.current
    const target = (selector && drawer.querySelector<HTMLElement>(selector)) || drawer.querySelector<HTMLElement>(FOCUSABLE)
    target?.focus()
  }

  useEffect(focusInitial, [])

  // Expanded from preview by something outside (another record was opened): bring focus in.
  const wasPeeked = useRef(peeked)
  useEffect(() => {
    const active = document.activeElement
    if (wasPeeked.current && !peeked && !drawerRef.current?.contains(active)) focusInitial()
    // Shrunk to preview: the body is now inert, so focus that was in it moves to the handle.
    if (!wasPeeked.current && peeked && (active === document.body || drawerRef.current?.contains(active))) {
      if (!headingRowRef.current?.contains(active)) handleRef.current?.focus()
    }
    wasPeeked.current = peeked
  }, [peeked])

  // Preview mode shows the handle and heading row; the heading can wrap, so measure it.
  useLayoutEffect(() => {
    const row = headingRowRef.current
    if (!row) return
    const measure = () => setPeekHeight(Math.ceil(row.offsetTop + row.offsetHeight + PEEK_GAP))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    return () => observer.disconnect()
  }, [])

  // The page behind must not scroll while the sheet is modal. In preview it keeps room for the
  // drawer at its foot so the last rows can still be reached.
  useEffect(() => {
    const root = document.documentElement
    if (!modal) {
      root.style.setProperty('--drawer-peek-space', `${peekHeight}px`)
      return () => root.style.removeProperty('--drawer-peek-space')
    }
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [modal, peekHeight])

  function dismiss() {
    if (prefersReducedMotion()) {
      onClose()
      return
    }
    setClosing(true)
    window.setTimeout(() => {
      onClose()
      // Still mounted when the caller asked first (unsaved changes): slide back up.
      setClosing(false)
    }, SETTLE_MS - 40)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Content that handles Escape itself (a menu, a panel asking first) prevents the default.
    if (event.key === 'Escape') {
      if (event.defaultPrevented) return
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (modal) trapTab(event, drawerRef.current)
  }

  // The press is followed on the window: a quick flick leaves the heading before the drag starts.
  const stopTrackingRef = useRef<(() => void) | null>(null)
  useEffect(() => () => stopTrackingRef.current?.(), [])

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || closing || dragRef.current) return
    const drawer = drawerRef.current
    if (!drawer) return
    const height = drawer.offsetHeight
    const drag: Drag = {
      pointerId: event.pointerId,
      startY: event.clientY,
      base: peeked ? height - peekHeight : 0,
      height,
      moved: false,
      lastY: event.clientY,
      lastTime: event.timeStamp,
      velocity: 0,
    }
    dragRef.current = drag

    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== drag.pointerId) return
      const dy = e.clientY - drag.startY
      if (!drag.moved) {
        if (Math.abs(dy) < DRAG_SLOP) return
        drag.moved = true
      }
      e.preventDefault()
      window.getSelection()?.removeAllRanges()
      const elapsed = e.timeStamp - drag.lastTime
      if (elapsed > 0) drag.velocity = (e.clientY - drag.lastY) / elapsed
      drag.lastY = e.clientY
      drag.lastTime = e.timeStamp
      setOffset(Math.max(0, drag.base + dy))
    }
    const end = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== drag.pointerId) return
      stop()
      if (drag.moved) settle(drag, e)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      dragRef.current = null
      stopTrackingRef.current = null
    }
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    stopTrackingRef.current = stop
  }

  function settle(drag: Drag, event: globalThis.PointerEvent) {
    // The press that ended a drag is not also a click on the close or handle button.
    suppressClickRef.current = true
    window.setTimeout(() => {
      suppressClickRef.current = false
    })

    const current = Math.max(0, drag.base + event.clientY - drag.startY)
    // Where a flick would carry the drawer, so a quick swipe counts as much as a long drag.
    const fresh = event.type !== 'pointercancel' && event.timeStamp - drag.lastTime < 100
    const projected = current + (fresh ? drag.velocity * 180 : 0)
    setOffset(null)

    if (!peekable) {
      if (projected > drag.height * 0.35) dismiss()
      return
    }
    const peekOffset = drag.height - peekHeight
    const closeAt = peekOffset + Math.max(48, peekHeight * 0.5)
    // A flick moves one step (full → preview → closed); closing from full takes a real drag past the preview.
    const startedPeeked = drag.base > 0
    if (current > closeAt || (startedPeeked && projected > closeAt)) dismiss()
    else onPeekedChange?.(projected > peekOffset / 2)
  }

  let transform: string | undefined
  if (closing) transform = 'translateY(100%)'
  else if (offset !== null) transform = `translateY(${offset}px)`
  else if (peeked) transform = `translateY(calc(100% - ${peekHeight}px - env(safe-area-inset-bottom)))`

  return createPortal(
    <div
      className={`${styles.backdrop} ${modal && !closing ? '' : styles.clear}`}
      onMouseDown={(event) => {
        if (modal && event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={drawerRef}
        className={`${styles.drawer} ${offset === null ? '' : styles.dragging}`}
        style={{ transform }}
        role="dialog"
        aria-modal={modal}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        onKeyDown={handleKeyDown}
      >
        <div
          className={styles.grab}
          onPointerDown={handlePointerDown}
          onClickCapture={(event) => {
            if (!suppressClickRef.current) return
            event.preventDefault()
            event.stopPropagation()
          }}
        >
          {peekable ? (
            <button
              ref={handleRef}
              type="button"
              className={styles.handleButton}
              aria-label={peeked ? 'Show full details' : 'Shrink to preview'}
              onClick={() => onPeekedChange?.(!peeked)}
            >
              <span className={styles.handle} />
            </button>
          ) : (
            <span className={styles.handle} aria-hidden="true" />
          )}
          <div ref={headingRowRef} className={styles.headingRow}>
            <div className={styles.heading}>{heading}</div>
            <button type="button" className={styles.close} aria-label={closeLabel} onClick={onClose}>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </div>
        </div>
        <div className={styles.body} inert={peeked}>
          {children}
        </div>
        {actions && (
          <div className={styles.actions} inert={peeked}>
            {actions}
          </div>
        )}
        <p className={styles.note}>{note}</p>
      </div>
    </div>,
    document.body,
  )
}
