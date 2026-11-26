import { formatDate } from '../../lib/dates'
import { DATE_CAPTIONS, deleteBlockedReason, hasDate, isOutOfOrder, statusOptions } from '../../domain/statusHistory'
import type { Status, StatusStep } from '../../domain/types'
import { Icon } from '../../ui/Icon'
import { StatusSelect } from './StatusSelect'
import styles from './StatusHistoryPanel.module.css'

interface StepCardProps {
  /** The whole draft, which decides what this step may become or whether it can go. */
  steps: StatusStep[]
  index: number
  /** Id for the step's name, which labels the card. */
  nameId: string
  editing: boolean
  onToggleEditing: () => void
  selectOpen: boolean
  onSelectOpenChange: (open: boolean) => void
  onStatusChange: (status: Status) => void
  onRemove: () => void
  onPickDate: () => void
}

/** One step of the history: its status and date, shown or edited, with delete and edit buttons. */
export function StepCard({
  steps,
  index,
  nameId,
  editing,
  onToggleEditing,
  selectOpen,
  onSelectOpenChange,
  onStatusChange,
  onRemove,
  onPickDate,
}: StepCardProps) {
  const step = steps[index]
  const blocked = deleteBlockedReason(steps, index)
  const late = isOutOfOrder(steps, index)
  const dateText = step.date ? formatDate(step.date) : 'No date'

  return (
    <article className={styles.card} aria-labelledby={nameId}>
      <div className={styles.cardHead}>
        <span className={styles.point} style={{ background: `var(--point-${step.status})` }} />
        <h3 id={nameId} className={styles.stepName}>
          {step.status}
        </h3>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={`Delete ${step.status} step`}
          aria-disabled={blocked ? true : undefined}
          title={blocked ?? undefined}
          onClick={() => {
            if (!blocked) onRemove()
          }}
        >
          <Icon name="trash-step" />
          {blocked && <span className="sr-only">. {blocked}</span>}
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={`Edit ${step.status} step`}
          aria-pressed={editing}
          data-step-edit={step.id}
          onClick={onToggleEditing}
        >
          <Icon name="pencil" />
        </button>
      </div>

      {editing ? (
        <div className={styles.fields}>
          <div className={styles.field}>
            {index === 0 ? (
              <span className={styles.fixed} title="The first step is always Applied.">
                Applied
              </span>
            ) : (
              <StatusSelect
                variant="field"
                value={step.status}
                options={statusOptions(steps, index, true)}
                open={selectOpen}
                onOpen={() => onSelectOpenChange(true)}
                onClose={() => onSelectOpenChange(false)}
                onSelect={onStatusChange}
                label={`Status of step ${index + 1}`}
              />
            )}
          </div>
          {hasDate(step.status) && (
            <div className={styles.field}>
              <button
                type="button"
                className={styles.dateButton}
                aria-haspopup="dialog"
                aria-label={`${DATE_CAPTIONS[step.status]}: ${step.date ? formatDate(step.date) : 'no date'}. Change`}
                data-step-date={step.id}
                onClick={onPickDate}
              >
                <span className={step.date ? undefined : styles.muted}>{dateText}</span>
                <Icon name="calendar" />
              </button>
            </div>
          )}
        </div>
      ) : (
        hasDate(step.status) && <p className={step.date ? styles.date : `${styles.date} ${styles.muted}`}>{dateText}</p>
      )}

      {late && (
        <p className={styles.warning}>
          <span aria-hidden="true">!</span> Earlier than the step before
        </p>
      )}
    </article>
  )
}
