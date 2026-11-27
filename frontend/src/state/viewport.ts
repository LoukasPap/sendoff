import { useSyncExternalStore } from 'react'

export type Viewport = 'mobile' | 'tablet' | 'desktop'

// Mobile follows the 390px design, tablet the 768px one. Above that the full table fits.
// Keep these in sync with the media queries in the CSS modules (639px / 1099px).
const MOBILE_QUERY = '(max-width: 639px)'
const TABLET_QUERY = '(max-width: 1099px)'

function read(): Viewport {
  if (window.matchMedia(MOBILE_QUERY).matches) return 'mobile'
  if (window.matchMedia(TABLET_QUERY).matches) return 'tablet'
  return 'desktop'
}

function subscribe(onChange: () => void) {
  const queries = [window.matchMedia(MOBILE_QUERY), window.matchMedia(TABLET_QUERY)]
  for (const query of queries) query.addEventListener('change', onChange)
  return () => {
    for (const query of queries) query.removeEventListener('change', onChange)
  }
}

/** Which of the three layouts the window is in. The mobile and tablet layouts swap components, not just styles. */
export function useViewport(): Viewport {
  return useSyncExternalStore(subscribe, read, () => 'desktop')
}
