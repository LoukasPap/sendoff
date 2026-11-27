import { pluralise } from '../../lib/format'
import { Icon } from '../../ui/Icon'
import styles from './StaleWarning.module.css'

interface StaleWarningProps {
  /** Days since the last status change. */
  days: number
  /** Names the record, e.g. "Product Designer at Notion". */
  label: string
  historyOpen: boolean
  historyId: string
  onToggleHistory: () => void
}

/**
 * Next to the ⋮ button of an open application whose status hasn't changed for the board's
 * reminder period. It opens the status history, where the user records what happened.
 */
export function StaleWarning({ days, label, historyOpen, historyId, onToggleHistory }: StaleWarningProps) {
  const quiet = `No status change in ${pluralise(days, 'day')}`
  return (
    <button
      type="button"
      className={styles.warning}
      title={quiet}
      aria-label={`${quiet}. Update the status of ${label}`}
      aria-expanded={historyOpen}
      aria-controls={historyOpen ? historyId : undefined}
      onClick={onToggleHistory}
    >
      <Icon name="alert" />
    </button>
  )
}

/** The same warning where there is no room for a button: an icon with a spoken label. */
export function StaleMark({ days }: { days: number }) {
  return (
    <span className={styles.mark} title={`No status change in ${pluralise(days, 'day')}`}>
      <Icon name="alert" />
      <span className="sr-only">, no status change in {pluralise(days, 'day')}</span>
    </span>
  )
}
