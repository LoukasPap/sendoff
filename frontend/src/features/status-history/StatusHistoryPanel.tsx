import { useEffect, useId, useRef, type KeyboardEvent } from 'react'
import { describe } from '../../lib/format'
import type { Application, StatusStep } from '../../domain/types'
import { StatusHistorySteps } from './StatusHistorySteps'
import { SAVE_FAILED, useHistoryDraft } from './useHistoryDraft'
import styles from './StatusHistoryPanel.module.css'

interface StatusHistoryPanelProps {
  app: Application
  id: string
  onSave: (steps: StatusStep[], attempt: number) => Promise<Application>
  /** Saved: the parent closes the panel without asking. */
  onSaved: () => void
  /** Cancel, Escape or collapse: the parent asks first when there are unsaved changes. */
  onRequestClose: () => void
  onDirtyChange: (dirty: boolean) => void
  /** Collapsing: the panel plays its closing animation, then calls `onClosed`. */
  closing: boolean
  onClosed: () => void
  /** Opens with the Applied step in edit mode, as asked for from the "Date applied" cell. */
  editApplied?: boolean
}

/**
 * The status history of one application, edited as a whole and saved with one request.
 * It opens and closes like an accordion under the application's row.
 */
export function StatusHistoryPanel({
  app,
  id,
  onSave,
  onSaved,
  onRequestClose,
  onDirtyChange,
  closing,
  onClosed,
  editApplied = false,
}: StatusHistoryPanelProps) {
  const headingId = useId()
  const history = useHistoryDraft({ app, editApplied, onSave, onSaved, onDirtyChange })
  const { dirty, saving, error } = history

  // Backup for when `animationend` never comes, e.g. in a background tab where animations pause.
  const onClosedRef = useRef(onClosed)
  useEffect(() => {
    onClosedRef.current = onClosed
  })
  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(() => onClosedRef.current(), 400)
    return () => window.clearTimeout(timer)
  }, [closing])

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    onRequestClose()
  }

  return (
    <div
      className={`${styles.reveal} ${closing ? styles.closing : ''}`}
      inert={closing || undefined}
      onAnimationEnd={(event) => {
        if (closing && event.target === event.currentTarget) onClosed()
      }}
    >
    <div className={styles.clip}>
    <section id={id} className={styles.panel} aria-labelledby={headingId} onKeyDown={handleKeyDown}>
      <div className={styles.head}>
        <div>
          <h2 id={headingId} className={styles.title}>
            Status history
          </h2>
          <p className={styles.subline}>Editing {describe(app)} · Oldest first</p>
        </div>
        <div className={styles.actions}>
          {dirty && !error && <p className={styles.hint}>Unsaved changes</p>}
          <button type="button" className={`btn ${styles.cancel}`} onClick={onRequestClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn btn-primary ${styles.save}`}
            aria-disabled={!dirty || saving || undefined}
            onClick={() => void history.save()}
          >
            {saving ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Saving…
              </>
            ) : error === SAVE_FAILED ? (
              'Retry'
            ) : (
              'Save changes'
            )}
          </button>
        </div>
      </div>

      <StatusHistorySteps app={app} history={history} />
    </section>
    </div>
    </div>
  )
}
