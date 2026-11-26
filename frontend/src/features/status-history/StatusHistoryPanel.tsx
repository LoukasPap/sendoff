import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { todayISO } from '../../lib/dates'
import { focusWhenReady } from '../../lib/focus'
import { describe } from '../../lib/format'
import { DATE_CAPTIONS, canInsertAfter, gapLabel, insertBlockedReason, sinceLabel, statusOptions } from '../../domain/statusHistory'
import type { Application, StatusStep } from '../../domain/types'
import { DatePickerModal } from '../../ui/DatePickerModal'
import { StatusMenu } from './StatusSelect'
import { StepCard } from './StepCard'
import { AddStep, StepConnector } from './StepConnector'
import { SAVE_FAILED, useHistoryDraft } from './useHistoryDraft'
import styles from './StatusHistoryPanel.module.css'

/** Where a new step goes: the menu that picks its status, anchored to the button that opened it. */
interface InsertTarget {
  anchor: HTMLElement
  position: number
}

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
  const menuId = useId()
  const history = useHistoryDraft({ app, editApplied, onSave, onSaved, onDirtyChange })
  const { draft, dirty, saving, error } = history
  const [selectOpenId, setSelectOpenId] = useState<string | null>(null)
  const [dateFor, setDateFor] = useState<StatusStep | null>(null)
  const [inserting, setInserting] = useState<InsertTarget | null>(null)
  const target = describe(app)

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

  const full = insertBlockedReason(draft)
  const last = draft[draft.length - 1]
  // Before the add button: the days from the last step to today.
  const since = sinceLabel(last, todayISO())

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
          <p className={styles.subline}>Editing {target} · Oldest first</p>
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

      <ol className={styles.steps} aria-label={`Status history of ${target}`}>
        {draft.map((step, index) => {
          const isLast = index === draft.length - 1
          return (
            <li key={step.id} className={styles.segment}>
              <StepCard
                steps={draft}
                index={index}
                nameId={`${menuId}-step-${index}`}
                editing={history.editingIds.has(step.id)}
                onToggleEditing={() => history.toggleEditing(step.id)}
                selectOpen={selectOpenId === step.id}
                onSelectOpenChange={(open) => setSelectOpenId(open ? step.id : null)}
                onStatusChange={(status) => history.setStatus(index, status)}
                onRemove={() => history.remove(index)}
                onPickDate={() => setDateFor(step)}
              />
              {!isLast && (
                <StepConnector
                  step={step}
                  gap={gapLabel(step, draft[index + 1])}
                  menuOpen={inserting?.position === index + 1}
                  blocked={full}
                  onOpenMenu={(anchor) => setInserting({ anchor, position: index + 1 })}
                />
              )}
            </li>
          )
        })}

        {canInsertAfter(draft, draft.length - 1) && (
          <AddStep
            last={last}
            since={since}
            menuOpen={inserting?.position === draft.length}
            blocked={full}
            onOpenMenu={(anchor) => setInserting({ anchor, position: draft.length })}
          />
        )}
      </ol>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {inserting &&
        createPortal(
          <StatusMenu
            id={menuId}
            anchor={inserting.anchor}
            value={null}
            options={statusOptions(draft, inserting.position, false)}
            label="Status of the new step"
            onSelect={(status) => history.insert(inserting.position, status)}
            onClose={(reason) => {
              const anchor = inserting.anchor
              setInserting(null)
              if (reason === 'escape' || reason === 'tab') anchor.focus()
            }}
          />,
          document.body,
        )}

      {dateFor && (
        <DatePickerModal
          title={DATE_CAPTIONS[dateFor.status]}
          description={target}
          value={dateFor.date}
          onSave={(date) => {
            history.setDate(dateFor.id, date)
            setDateFor(null)
            focusWhenReady(`[data-step-date="${dateFor.id}"]`)
          }}
          onCancel={() => {
            setDateFor(null)
            focusWhenReady(`[data-step-date="${dateFor.id}"]`)
          }}
        />
      )}
    </section>
    </div>
    </div>
  )
}
