import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

type Politeness = 'polite' | 'assertive'
type Announce = (message: string, politeness?: Politeness) => void

const AnnouncerContext = createContext<Announce>(() => {})

/** Hosts the visually hidden live regions that announce saves, errors and list changes. */
export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [polite, setPolite] = useState('')
  const [assertive, setAssertive] = useState('')

  const announce = useCallback<Announce>((message, politeness = 'polite') => {
    const set = politeness === 'assertive' ? setAssertive : setPolite
    // Clearing first makes screen readers repeat an identical message.
    set('')
    window.setTimeout(() => set(message), 60)
  }, [])

  return (
    <AnnouncerContext.Provider value={announce}>
      {children}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {polite}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {assertive}
      </div>
    </AnnouncerContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAnnounce(): Announce {
  return useContext(AnnouncerContext)
}
