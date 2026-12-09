import { useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import styles from './FloatingError.module.css'

interface FloatingErrorProps {
  /** The element the message sits under. */
  anchor: RefObject<HTMLElement | null>
  id?: string
  role?: 'alert'
  children: ReactNode
}

interface Box {
  top: number
  left: number
  width: number
}

/**
 * An error message under `anchor` that takes no space and is never clipped: it is drawn on the
 * page itself, not inside the table, so a short table or its scroll box can't cut it off.
 */
export function FloatingError({ anchor, id, role, children }: FloatingErrorProps) {
  const [box, setBox] = useState<Box | null>(null)

  useLayoutEffect(() => {
    const element = anchor.current
    if (!element) return
    const place = () => {
      const rect = element.getBoundingClientRect()
      setBox({ top: rect.bottom + 2, left: rect.left, width: rect.width })
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(element)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [anchor])

  return createPortal(
    <p
      id={id}
      role={role}
      className={styles.error}
      style={box ? { top: box.top, left: box.left, minWidth: box.width } : { visibility: 'hidden' }}
    >
      {children}
    </p>,
    document.body,
  )
}
