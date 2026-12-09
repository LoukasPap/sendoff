import { pluralise } from '../../lib/format'
import { Icon } from '../../ui/Icon'
import { useAnchoredTip } from '../../ui/useCursorTip'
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
  const tip = useAnchoredTip(quiet)
  return (
    <>
      <button
        type="button"
        className={styles.warning}
        aria-label={`${quiet}. Update the status of ${label}`}
        aria-expanded={historyOpen}
        aria-controls={historyOpen ? historyId : undefined}
        onClick={onToggleHistory}
        {...tip.handlers}
      >
        <Icon name="alert" />
      </button>
      {tip.tip}
    </>
  )
}

/** The same warning where there is no room for a button: an icon with a spoken label. */
export function StaleMark({ days }: { days: number }) {
  const tip = useAnchoredTip(`No status change in ${pluralise(days, 'day')}`)
  return (
    <>
      <span className={styles.mark} {...tip.handlers}>
        <Icon name="alert" />
        <span className="sr-only">, no status change in {pluralise(days, 'day')}</span>
      </span>
      {tip.tip}
    </>
  )
}
