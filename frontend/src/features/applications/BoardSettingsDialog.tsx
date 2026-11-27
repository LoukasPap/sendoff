import { useId, useState } from 'react'
import { FIELD_LABELS, HIDEABLE_FIELDS } from '../../domain/types'
import { STALE_DAYS_MAX, STALE_DAYS_MIN, isStaleDays, type BoardSettings } from '../../state/boardSettings'
import { Modal } from '../../ui/Modal'
import styles from './BoardSettingsDialog.module.css'

interface BoardSettingsDialogProps {
  settings: BoardSettings
  /** Every change applies at once; there is nothing to save. */
  onChange: (next: BoardSettings) => void
  onClose: () => void
}

/** Which optional columns show, and after how many quiet days an application gets a warning. */
export function BoardSettingsDialog({ settings, onChange, onClose }: BoardSettingsDialogProps) {
  const daysId = useId()
  const daysHintId = useId()
  // What is typed, which may be briefly invalid (an empty field); only valid numbers apply.
  const [days, setDays] = useState(String(settings.staleDays))
  const daysValid = isStaleDays(Number(days)) && days.trim() !== ''

  return (
    <Modal
      title="Board settings"
      description="Saved in this browser."
      width={380}
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className={styles.body}>
        <fieldset className={styles.group}>
          <legend className={styles.legend}>Columns</legend>
          {HIDEABLE_FIELDS.map((field) => {
            const shown = !settings.hidden.includes(field)
            return (
              <label key={field} className={styles.toggle}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={shown}
                  onChange={() =>
                    onChange({
                      ...settings,
                      hidden: shown ? [...settings.hidden, field] : settings.hidden.filter((hidden) => hidden !== field),
                    })
                  }
                />
                {FIELD_LABELS[field]}
              </label>
            )
          })}
          <p className={styles.hint}>Role, company, salary and status always show. Phones show role and company only.</p>
        </fieldset>

        <div className={styles.group}>
          <label htmlFor={daysId} className={styles.legend}>
            Status reminder
          </label>
          <div className={styles.daysRow}>
            <span>Warn after</span>
            <input
              id={daysId}
              type="number"
              inputMode="numeric"
              min={STALE_DAYS_MIN}
              max={STALE_DAYS_MAX}
              step={1}
              className={`${styles.days} ${daysValid ? '' : styles.invalid}`}
              value={days}
              aria-describedby={daysHintId}
              aria-invalid={daysValid ? undefined : true}
              onChange={(event) => {
                const text = event.target.value
                setDays(text)
                const value = Number(text)
                if (text.trim() !== '' && isStaleDays(value)) onChange({ ...settings, staleDays: value })
              }}
              onBlur={() => setDays(String(settings.staleDays))}
            />
            <span>days</span>
          </div>
          <p id={daysHintId} className={`${styles.hint} ${daysValid ? '' : styles.error}`}>
            {daysValid
              ? 'An open application shows a warning when its status hasn’t changed for this long.'
              : `Enter a whole number from ${STALE_DAYS_MIN} to ${STALE_DAYS_MAX}.`}
          </p>
        </div>
      </div>
    </Modal>
  )
}
