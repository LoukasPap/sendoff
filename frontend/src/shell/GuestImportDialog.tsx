import { pluralise } from '../lib/format'
import { Modal } from '../ui/Modal'

interface GuestImportDialogProps {
  count: number
  busy: boolean
  onImport: () => void
  onDiscard: () => void
  onLater: () => void
}

/**
 * Shown after sign-in when the account already has applications and this browser holds more
 * from before. Closing it (Escape, backdrop) decides nothing: they stay here until the next visit.
 */
export function GuestImportDialog({ count, busy, onImport, onDiscard, onLater }: GuestImportDialogProps) {
  return (
    <Modal
      title="Add your saved applications?"
      description={`This browser has ${pluralise(count, 'application')} saved from before you signed in. Add them to your account, or discard them. Discarding removes them from this browser for good.`}
      onClose={busy ? () => {} : onLater}
      initialFocus="[data-autofocus]"
      width={440}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onLater}>
            Decide later
          </button>
          <button type="button" className="btn btn-destructive" disabled={busy} onClick={onDiscard}>
            Discard
          </button>
          <button type="button" className="btn btn-primary" data-autofocus disabled={busy} onClick={onImport}>
            {busy ? 'Adding…' : 'Add to account'}
          </button>
        </>
      }
    />
  )
}
