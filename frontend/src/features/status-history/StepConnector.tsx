import type { StatusStep } from '../../domain/types'
import { Icon } from '../../ui/Icon'
import styles from './StatusHistoryPanel.module.css'

interface StepConnectorProps {
  /** The step the connector leaves from. */
  step: StatusStep
  /** Days between this step and the next, when both are dated and in order. */
  gap: string | null
  menuOpen: boolean
  /** Why no step can be added, if so. */
  blocked: string | null
  onOpenMenu: (anchor: HTMLElement) => void
}

/** The line between two steps, with the button that inserts a step there and the days between. */
export function StepConnector({ step, gap, menuOpen, blocked, onOpenMenu }: StepConnectorProps) {
  return (
    <div className={styles.connector}>
      <button
        type="button"
        className={styles.insert}
        aria-label={`Add a step after ${step.status}`}
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        aria-disabled={blocked ? true : undefined}
        title={blocked ?? `Add a step after ${step.status}`}
        onClick={(event) => {
          if (!blocked) onOpenMenu(event.currentTarget)
        }}
      >
        <Icon name="plus-step" />
      </button>
      {gap && (
        <span className={styles.gap}>
          <span className="sr-only">Time between these steps: </span>
          {gap}
        </span>
      )}
    </div>
  )
}

interface AddStepProps {
  last: StatusStep
  /** Days from the last step to today, when it is dated before today. */
  since: string | null
  menuOpen: boolean
  blocked: string | null
  onOpenMenu: (anchor: HTMLElement) => void
}

/** The end of the history: the days since the last step, and the button that adds one after it. */
export function AddStep({ last, since, menuOpen, blocked, onOpenMenu }: AddStepProps) {
  return (
    <li className={`${styles.segment} ${styles.addSegment}`}>
      {since ? (
        <div className={styles.connector} title={`Since the ${last.status} step`}>
          <span className={styles.gap}>
            <span className="sr-only">Time since the last step: </span>
            {since}
          </span>
        </div>
      ) : (
        <span className={styles.line} aria-hidden="true" />
      )}
      <button
        type="button"
        className={styles.add}
        aria-label="Add status"
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        aria-disabled={blocked ? true : undefined}
        title={blocked ?? 'Add status'}
        onClick={(event) => {
          if (!blocked) onOpenMenu(event.currentTarget)
        }}
      >
        <Icon name="plus-step" />
      </button>
    </li>
  )
}
