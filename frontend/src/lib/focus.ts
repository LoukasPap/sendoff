/**
 * Focuses the first element matching `selector`, waiting a few frames for React to
 * commit the render that creates it.
 */
export function focusWhenReady(selector: string, frames = 20): void {
  const attempt = (remaining: number) => {
    const el = document.querySelector<HTMLElement>(selector)
    if (el) {
      el.focus()
      return
    }
    if (remaining > 0) requestAnimationFrame(() => attempt(remaining - 1))
  }
  requestAnimationFrame(() => attempt(frames))
}

export const cellKey = (id: string, field: string) => `${id}:${field}`

export const cellSelector = (id: string, field: string) => `[data-cell="${cellKey(id, field)}"]`
