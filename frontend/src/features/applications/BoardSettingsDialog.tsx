import { useId, useRef, useState } from 'react'
import { isSignedIn } from '../../api/session'
import { STALE_DAYS_MAX, STALE_DAYS_MIN, isStaleDays, type BoardSettings } from '../../domain/boardSettings'
import { FIELD_LABELS, HIDEABLE_FIELDS } from '../../domain/types'
import { useSalaryPeriod } from '../../state/salaryPeriod'
import { useViewport } from '../../state/viewport'
import { Icon } from '../../ui/Icon'
import { Modal } from '../../ui/Modal'
import styles from './BoardSettingsDialog.module.css'
import { SalaryPeriodSwitch } from './SalaryPeriodSwitch'

interface BoardSettingsDialogProps {
  settings: BoardSettings
  /** Saves the changes. Rejects when saving fails; the dialog then stays open with a retry. */
  onSave: (next: BoardSettings, attempt: number) => Promise<void>
  onClose: () => void
}

/**
 * Which optional columns show, and after how many quiet days an application gets a warning. On
 * mobile, where the toolbar has no room, also whether salaries show per year or month.
 * Changes apply when saved with Done; Close drops them.
 */
export function BoardSettingsDialog({ settings, onSave, onClose }: BoardSettingsDialogProps) {
  const daysId = useId()
  const daysHintId = useId()
  const mobile = useViewport() === 'mobile'
  const { period, setPeriod } = useSalaryPeriod()
  const [chosenPeriod, setChosenPeriod] = useState(period)
  const [hidden, setHidden] = useState(settings.hidden)
  // What is typed, which may be briefly invalid (an empty field).
  const [days, setDays] = useState(String(settings.staleDays))
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const attempt = useRef(0)
  const daysValid = isStaleDays(Number(days)) && days.trim() !== ''

  async function save() {
    if (saving) return
    if (!daysValid) {
      document.getElementById(daysId)?.focus()
      return
    }
    const next: BoardSettings = { hidden, staleDays: Number(days) }
    if (next.staleDays === settings.staleDays && sameFields(next.hidden, settings.hidden)) {
      setPeriod(chosenPeriod)
      onClose()
      return
    }
    attempt.current += 1
    setSaving(true)
    setFailed(false)
    try {
      await onSave(next, attempt.current)
      setPeriod(chosenPeriod)
      onClose()
    } catch {
      setSaving(false)
      setFailed(true)
    }
  }

  return (
    <Modal
      title="Board settings"
      description={isSignedIn() ? 'Saved to your account.' : 'Saved in this browser.'}
      width={380}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn btn-primary" onClick={save} aria-disabled={saving || undefined}>
            {saving ? 'Saving…' : failed ? 'Retry' : 'Done'}
          </button>
        </>
      }
    >
      <div className={styles.body}>
        <fieldset className={styles.group}>
          <legend className={styles.legend}>Columns</legend>
          {HIDEABLE_FIELDS.map((field) => {
            const shown = !hidden.includes(field)
            return (
              <div key={field} className={`${styles.column} ${shown ? '' : styles.off}`}>
                <span>{FIELD_LABELS[field]}</span>
                <button
                  type="button"
                  className={styles.eye}
                  aria-pressed={shown}
                  aria-label={`Show ${FIELD_LABELS[field]}`}
                  title={shown ? `Hide ${FIELD_LABELS[field]}` : `Show ${FIELD_LABELS[field]}`}
                  onClick={() => setHidden(shown ? [...hidden, field] : hidden.filter((other) => other !== field))}
                >
                  <Icon name={shown ? 'eye-on' : 'eye-off'} />
                </button>
              </div>
            )
          })}
          <p className={styles.hint}>Role, company, salary and status always show. Mobiles show role and company only.</p>
        </fieldset>

        <div className={styles.group}>
          <label htmlFor={daysId} className={styles.legend}>
            Status reminder
          </label>
          <div className={styles.daysRow}>
            <span>Warn me after</span>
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
              onChange={(event) => setDays(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') save()
              }}
            />
            <span>days</span>
          </div>
          <p id={daysHintId} className={`${styles.hint} ${daysValid ? '' : styles.error}`}>
            {daysValid
              ? 'An open application shows a warning when its status hasn’t changed for this long.'
              : `Enter a whole number from ${STALE_DAYS_MIN} to ${STALE_DAYS_MAX}.`}
          </p>
        </div>

        {mobile && (
          <div className={styles.group}>
            <span className={styles.legend}>Salaries in EUR per</span>
            <div>
              <SalaryPeriodSwitch value={chosenPeriod} onChange={setChosenPeriod} />
            </div>
            <p className={styles.hint}>Remembered in this browser. You always enter salaries per year.</p>
          </div>
        )}

        {failed && (
          <p className={`${styles.hint} ${styles.error}`} role="alert">
            Couldn’t save the settings. Check your connection and try again.
          </p>
        )}
      </div>
    </Modal>
  )
}

const sameFields = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((field) => b.includes(field))
