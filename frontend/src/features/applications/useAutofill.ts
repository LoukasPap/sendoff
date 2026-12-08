import { useState } from 'react'
import { signIn } from '../../api/auth'
import { autofillAccess } from '../../api/autofill'
import type { AutofillInput, AutofillRow } from '../../domain/autofill'
import { focusWhenReady } from '../../lib/focus'
import { useAnnounce } from '../../state/announcer'
import { useAutofillQueue } from './useAutofillQueue'

/** The open popover: where it hangs, and the row it adds a description to, if any. */
export interface AutofillPopoverState {
  anchor: HTMLElement
  rowId?: string
}

function announcement(row: AutofillRow): string {
  if (row.state === 'needs-review') return `Autofill ready for review: ${row.suggestion?.role}${row.suggestion?.company ? ` at ${row.suggestion.company}` : ''}.`
  if (row.state === 'needs-description') return `${row.message} Paste the job’s description to continue.`
  return `Autofill stopped. ${row.message}`
}

/** Fill from link: the popover that starts it, and the rows it makes. */
export function useAutofill() {
  const announce = useAnnounce()
  const queue = useAutofillQueue((row) => announce(announcement(row)))
  const [popover, setPopover] = useState<AutofillPopoverState | null>(null)

  function close(restoreFocus: boolean) {
    if (restoreFocus) popover?.anchor.focus()
    setPopover(null)
  }

  return {
    available: autofillAccess() !== 'unavailable',
    rows: queue.rows,
    popover,
    /** Call straight from the click: a guest gets the sign-in popup, which the browser only allows then. */
    open(anchor: HTMLElement, rowId?: string) {
      if (autofillAccess() === 'sign-in') {
        void signIn()
        return
      }
      setPopover((current) => (current && current.anchor === anchor ? null : { anchor, rowId }))
    },
    close,
    submit(input: AutofillInput) {
      const rowId = popover?.rowId
      if (rowId) queue.describe(rowId, input.text!)
      else queue.add(input)
      announce('Autofill started.')
      if (rowId) focusWhenReady('[data-autofill-button]')
      close(!rowId)
    },
    remove: queue.remove,
    signInAgain: () => void signIn(),
  }
}
