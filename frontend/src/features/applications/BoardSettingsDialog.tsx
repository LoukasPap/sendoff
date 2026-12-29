import { useId, useRef, useState } from 'react'
import { authConfigured, currentUser, signIn, signOut } from '../../api/auth'
import { gmailAvailable } from '../../api/gmail'
import { isSignedIn } from '../../api/session'
import { STALE_DAYS_MAX, STALE_DAYS_MIN, isStaleDays, type BoardSettings } from '../../domain/boardSettings'
import { FIELD_LABELS, HIDEABLE_FIELDS } from '../../domain/types'
import { useSalaryPeriod } from '../../state/salaryPeriod'
import { useTheme, type DarkStyle, type Theme } from '../../state/theme'
import { useViewport } from '../../state/viewport'
import { Icon } from '../../ui/Icon'
import { Modal } from '../../ui/Modal'
import { SegmentedControl } from '../../ui/SegmentedControl'
import styles from './BoardSettingsDialog.module.css'
import { GmailSection } from './GmailSection'
import { SalaryPeriodSwitch } from './SalaryPeriodSwitch'

interface BoardSettingsDialogProps {
  settings: BoardSettings
  /** Saves the changes. Rejects when saving fails; the dialog then stays open with a retry. */
  onSave: (next: BoardSettings, attempt: number) => Promise<void>
  onClose: () => void
}

const THEMES: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

const DARK_STYLES: { value: DarkStyle; label: string }[] = [
  { value: 'gray', label: 'Gray' },
  { value: 'green', label: 'Green' },
]

/**
 * Which optional columns show, and after how many quiet days an application gets a warning. On
 * mobile, where the toolbar has no room, also whether salaries show per year or month. Also which
 * mode (light or dark) and which style the dark theme uses, gray or green. On mobile it also holds
 * the account, which has no room in the header there. Signed in, it also connects Gmail.
 * Changes apply when saved with Done; Close drops them.
 */
export function BoardSettingsDialog({ settings, onSave, onClose }: BoardSettingsDialogProps) {
  const daysId = useId()
  const daysHintId = useId()
  const mobile = useViewport() === 'mobile'
  const { period, setPeriod } = useSalaryPeriod()
  const [chosenPeriod, setChosenPeriod] = useState(period)
  const { theme, setTheme, darkStyle, setDarkStyle } = useTheme()
  const [chosenTheme, setChosenTheme] = useState(theme)
  const [chosenDarkStyle, setChosenDarkStyle] = useState(darkStyle)
  // Signing in and out both leave the page, so this is read once.
  const [user] = useState(currentUser)
  const [hidden, setHidden] = useState(settings.hidden)
  // What is typed, which may be briefly invalid (an empty field).
  const [days, setDays] = useState(String(settings.staleDays))
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const attempt = useRef(0)
  const daysValid = isStaleDays(Number(days)) && days.trim() !== ''

  /** The choices remembered in this browser. */
  function applyLocal() {
    setPeriod(chosenPeriod)
    setTheme(chosenTheme)
    setDarkStyle(chosenDarkStyle)
  }

  async function save() {
    if (saving) return
    if (!daysValid) {
      document.getElementById(daysId)?.focus()
      return
    }
    const next: BoardSettings = { hidden, staleDays: Number(days) }
    if (next.staleDays === settings.staleDays && sameFields(next.hidden, settings.hidden)) {
      applyLocal()
      onClose()
      return
    }
    attempt.current += 1
    setSaving(true)
    setFailed(false)
    try {
      await onSave(next, attempt.current)
      applyLocal()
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
        {mobile && (user || authConfigured) && (
          <section className={styles.accountCard} aria-label="Account settings">
            <span className={styles.legend}>Account</span>
            <div className={styles.account}>
              {user ? (
                <>
                  <span className={styles.who}>
                    <span className={styles.accountName}>{user.name ?? user.email}</span>
                    {user.name && <span className={styles.hint}>{user.email}</span>}
                  </span>
                  <button type="button" className="btn" onClick={signOut}>
                    Sign out
                  </button>
                </>
              ) : (
                <>
                  <span className={styles.hint}>Sign in to keep your applications across devices.</span>
                  <button type="button" className="btn" onClick={() => void signIn()}>
                    <Icon name="google" />
                    Sign in
                  </button>
                </>
              )}
            </div>
          </section>
        )}

        {gmailAvailable() && <GmailSection />}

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

        {mobile && (
          <div className={styles.group}>
            <span className={styles.legend}>Appearance</span>
            <div>
              <SegmentedControl label="Light or dark mode" value={chosenTheme} options={THEMES} onChange={setChosenTheme} />
            </div>
            <p className={styles.hint}>Remembered in this browser.</p>
          </div>
        )}

        <div className={styles.group}>
          <span className={styles.legend}>Dark theme</span>
          <div>
            <SegmentedControl label="Dark theme style" value={chosenDarkStyle} options={DARK_STYLES} onChange={setChosenDarkStyle} />
          </div>
          <p className={styles.hint}>Used when dark mode is on. Remembered in this browser.</p>
        </div>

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
