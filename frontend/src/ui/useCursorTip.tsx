import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Tip } from './Tip'

/** How long the mouse stays over the element before the tip shows. */
const DELAY = 300

/**
 * Handlers that show a tip beside the mouse while it is over the element, and the tip itself.
 * `text` is `undefined` while there is nothing to show, e.g. while the element is being edited.
 */
export function useCursorTip(text: ReactNode) {
  return useHoverTip(text, false)
}

/** The same, but the tip stays put under the element instead of following the mouse. */
export function useAnchoredTip(text: ReactNode) {
  return useHoverTip(text, true)
}

function useHoverTip(text: ReactNode, anchored: boolean) {
  const [over, setOver] = useState(false)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const point = useRef({ x: 0, y: 0 })

  function hide() {
    setOver(false)
    setAt(null)
  }

  // An element that turns into an editor never gets `mouseleave`, so the hover ends with its text.
  if (!text && over) hide()

  useEffect(() => {
    if (!over) return
    const timer = window.setTimeout(() => setAt(point.current), DELAY)
    // A click, a key or a scroll anywhere means the tip is no longer what is being looked at.
    const events = ['mousedown', 'keydown', 'scroll'] as const
    events.forEach((event) => window.addEventListener(event, hide, true))
    return () => {
      window.clearTimeout(timer)
      events.forEach((event) => window.removeEventListener(event, hide, true))
    }
  }, [over])

  const track = (event: MouseEvent) => {
    const box = anchored ? event.currentTarget.getBoundingClientRect() : null
    point.current = box ? { x: box.left, y: box.bottom } : { x: event.clientX, y: event.clientY }
    setOver(true)
    setAt((shown) => (shown && !anchored ? point.current : shown))
  }

  return {
    handlers: text ? { onMouseEnter: track, onMouseMove: track, onMouseLeave: hide } : {},
    tip:
      text && at ? (
        <Tip x={at.x} y={at.y} {...(anchored && { dx: 0, dy: 6 })}>
          {text}
        </Tip>
      ) : null,
  }
}
