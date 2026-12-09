import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import styles from './Tip.module.css'

const GAP = 8

interface TipProps {
  /** Viewport coordinates the tip hangs from. */
  x: number
  y: number
  /** How far right of and below the point the tip starts. */
  dx?: number
  dy?: number
  children: ReactNode
}

/** The UI's small hover note: same surface, radius and shadow as its other floating notes. */
export function Tip({ x, y, dx = 14, dy = 18, children }: TipProps) {
  const ref = useRef<HTMLSpanElement>(null)

  // Placed after measuring, so it flips to the other side of the point at a window edge.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    let left = x + dx
    let top = y + dy
    if (left + width > window.innerWidth - GAP) left = x - dx - width
    if (top + height > window.innerHeight - GAP) top = y - dy - height
    el.style.left = `${Math.max(GAP, left)}px`
    el.style.top = `${Math.max(GAP, top)}px`
  })

  return createPortal(
    <span ref={ref} className={styles.tip} aria-hidden="true">
      {children}
    </span>,
    document.body,
  )
}
