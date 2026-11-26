import { formatDate } from '../../lib/dates'
import { describe } from '../../lib/format'
import { stepDate } from '../../domain/statusHistory'
import type { Application } from '../../domain/types'
import { Icon } from '../../ui/Icon'
import { StatusBadge } from './StatusBadge'
import styles from './StatusHistoryTrigger.module.css'

interface StatusHistoryTriggerProps {
  app: Application
  expanded: boolean
  controls: string
  dataAttr: Record<string, string>
  onToggle: () => void
}

/** The status cell: the current status and its date. Opens the history under the row. */
export function StatusHistoryTrigger({ app, expanded, controls, dataAttr, onToggle }: StatusHistoryTriggerProps) {
  const last = app.statusHistory[app.statusHistory.length - 1]
  return (
    <button
      type="button"
      className={`${styles.trigger} ${expanded ? styles.triggerOpen : ''}`}
      aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}
      aria-label={`Status: ${app.status}. ${describe(app)}. ${expanded ? 'Hide' : 'Show'} status history`}
      onClick={onToggle}
      {...dataAttr}
    >
      <span className={styles.triggerMain}>
        <StatusBadge status={app.status} />
        {stepDate(last) && app.statusHistory.length > 1 && <span className={styles.triggerDate}>{formatDate(stepDate(last))}</span>}
      </span>
      <Icon name="chevron-down" className={styles.triggerChevron} />
    </button>
  )
}
