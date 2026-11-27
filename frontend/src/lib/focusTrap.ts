import type { KeyboardEvent } from 'react'

export const FOCUSABLE = [
  'button:not([disabled])',
  'input:not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  'a[href]',
  '[tabindex]',
]
  .map((selector) => `${selector}:not([tabindex="-1"])`)
  .join(',')

/**
 * Keeps Tab inside `container`. Events from layers rendered on top of it (a nested dialog or a
 * popover portal) reach this handler through React's tree, so those are left to their own layer.
 */
export function trapTab(event: KeyboardEvent<HTMLElement>, container: HTMLElement | null) {
  if (event.key !== 'Tab' || !container) return
  const active = document.activeElement
  if (active && active !== document.body && !container.contains(active)) return
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE))
  if (nodes.length === 0) return
  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  if (event.shiftKey && (active === first || !container.contains(active))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || !container.contains(active))) {
    event.preventDefault()
    first.focus()
  }
}
