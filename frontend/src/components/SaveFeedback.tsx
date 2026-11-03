import type { PendingEdit } from '../state/useApplications'
import styles from './SaveFeedback.module.css'

interface SaveFeedbackProps {
  pending: PendingEdit
  /** Lower-case field name used in button labels, e.g. "salary". */
  fieldName: string
  onRetry: () => void
  onDiscard: () => void
}

/** Inline state of a cell edit that failed to save. */
export function SaveFeedback({ pending, fieldName, onRetry, onDiscard }: SaveFeedbackProps) {
  // While saving, the toolbar shows the only indicator; the cell just dims.
  if (pending.phase === 'saving') return null

  return (
    <div className={styles.error} role="alert">
      <p>{pending.error}</p>
      <div className={styles.actions}>
        <button type="button" className="link-btn" onClick={onRetry} aria-label={`Retry saving ${fieldName}`}>
          Retry
        </button>
        <button type="button" className="link-btn" onClick={onDiscard} aria-label={`Discard ${fieldName} change`}>
          Discard
        </button>
      </div>
    </div>
  )
}
