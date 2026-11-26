import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { formatDate, todayISO } from '../lib/dates'
import { focusWhenReady } from '../lib/focus'
import { describe } from '../lib/format'
import {
  DATE_CAPTIONS,
  canInsertAfter,
  deleteBlockedReason,
  gapLabel,
  hasDate,
  historyProblem,
  insertBlockedReason,
  isOutOfOrder,
  newStep,
  sameHistory,
  sinceLabel,
  statusOptions,
  stepDate,
} from '../lib/statusHistory'
import { useAnnounce } from '../state/announcer'
import type { Application, Status, StatusStep } from '../types'
import { DatePickerModal } from './DatePickerModal'
import { Icon } from './Icon'
import { StatusBadge } from './StatusBadge'
import { StatusMenu, StatusSelect } from './StatusSelect'
import styles from './StatusHistoryPanel.module.css'

const SAVE_FAILED = 'Couldn’t save the status history. Your changes are still here.'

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
  const announce = useAnnounce()
  const headingId = useId()
  const menuId = useId()
  const [base, setBase] = useState(app.statusHistory)
  const [draft, setDraft] = useState(app.statusHistory)
  const [editingIds, setEditingIds] = useState<Set<string>>(() => new Set(editApplied ? [app.statusHistory[0].id] : []))
  const [selectOpenId, setSelectOpenId] = useState<string | null>(null)
  const [dateFor, setDateFor] = useState<StatusStep | null>(null)
  const [inserting, setInserting] = useState<InsertTarget | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const dirty = !sameHistory(draft, base)
  const target = describe(app)

  // Saved elsewhere (another tab, a reload) while nothing here is changed: show the new history.
  if (base !== app.statusHistory && !dirty) {
    setBase(app.statusHistory)
    setDraft(app.statusHistory)
  }

  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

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

  function change(steps: StatusStep[]) {
    setDraft(steps)
    setError(null)
  }

  function toggleEditing(stepId: string) {
    setEditingIds((prev) => {
      const next = new Set(prev)
      if (next.has(stepId)) next.delete(stepId)
      else next.add(stepId)
      return next
    })
  }

  function setStatus(index: number, status: Status) {
    // Negotiation has no date, so switching to it drops the date.
    change(draft.map((step, i) => (i === index ? { ...step, status, date: hasDate(status) ? step.date : null } : step)))
  }

  function setDate(stepId: string, date: string | null) {
    change(draft.map((step) => (step.id === stepId ? { ...step, date } : step)))
  }

  function remove(index: number) {
    const step = draft[index]
    change(draft.filter((_, i) => i !== index))
    announce(`${step.status} step removed. Save changes to keep it removed.`)
    focusWhenReady(`[data-step-edit="${draft[index - 1].id}"]`)
  }

  function insert(position: number, status: Status) {
    const step = newStep(status)
    change([...draft.slice(0, position), step, ...draft.slice(position)])
    if (hasDate(status)) {
      // Opens straight on its date, the one thing left to fill in.
      setEditingIds((prev) => new Set(prev).add(step.id))
      announce(`${status} step added. Pick its date, then save changes.`)
      focusWhenReady(`[data-step-date="${step.id}"]`)
    } else {
      announce(`${status} step added. Save changes to keep it.`)
      focusWhenReady(`[data-step-edit="${step.id}"]`)
    }
  }

  async function save() {
    if (!dirty || saving) return
    const problem = historyProblem(draft)
    if (problem) {
      setError(problem)
      return
    }
    const next = attempt + 1
    setAttempt(next)
    setSaving(true)
    setError(null)
    try {
      await onSave(draft, next)
      announce(`Status history saved for ${target}.`)
      onSaved()
    } catch {
      setSaving(false)
      setError(SAVE_FAILED)
      announce(`Couldn’t save the status history for ${target}. Retry or cancel.`, 'assertive')
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    onRequestClose()
  }

  const full = insertBlockedReason(draft)
  // Before the add button: the days from the last step to today.
  const since = sinceLabel(draft[draft.length - 1], todayISO())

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
            onClick={() => void save()}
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
          const editing = editingIds.has(step.id)
          const blocked = deleteBlockedReason(draft, index)
          const late = isOutOfOrder(draft, index)
          const isLast = index === draft.length - 1
          const gap = isLast ? null : gapLabel(step, draft[index + 1])
          const nameId = `${menuId}-step-${index}`
          return (
            <li key={step.id} className={styles.segment}>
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
                      if (!blocked) remove(index)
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
                    onClick={() => toggleEditing(step.id)}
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
                          options={statusOptions(draft, index, true)}
                          open={selectOpenId === step.id}
                          onOpen={() => setSelectOpenId(step.id)}
                          onClose={() => setSelectOpenId(null)}
                          onSelect={(status) => setStatus(index, status)}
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
                          onClick={() => setDateFor(step)}
                        >
                          <span className={step.date ? undefined : styles.muted}>{step.date ? formatDate(step.date) : 'No date'}</span>
                          <Icon name="calendar" />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  hasDate(step.status) && (
                    <p className={step.date ? styles.date : `${styles.date} ${styles.muted}`}>
                      {step.date ? formatDate(step.date) : 'No date'}
                    </p>
                  )
                )}

                {late && (
                  <p className={styles.warning}>
                    <span aria-hidden="true">!</span> Earlier than the step before
                  </p>
                )}
              </article>

              {!isLast && (
                <div className={styles.connector}>
                  <button
                    type="button"
                    className={styles.insert}
                    aria-label={`Add a step after ${step.status}`}
                    aria-haspopup="listbox"
                    aria-expanded={inserting?.position === index + 1}
                    aria-disabled={full ? true : undefined}
                    title={full ?? `Add a step after ${step.status}`}
                    onClick={(event) => {
                      if (!full) setInserting({ anchor: event.currentTarget, position: index + 1 })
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
              )}
            </li>
          )
        })}

        {canInsertAfter(draft, draft.length - 1) && (
          <li className={`${styles.segment} ${styles.addSegment}`}>
            {since ? (
              <div className={styles.connector} title={`Since the ${draft[draft.length - 1].status} step`}>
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
              aria-expanded={inserting?.position === draft.length}
              aria-disabled={full ? true : undefined}
              title={full ?? 'Add status'}
              onClick={(event) => {
                if (!full) setInserting({ anchor: event.currentTarget, position: draft.length })
              }}
            >
              <Icon name="plus-step" />
            </button>
          </li>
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
            onSelect={(status) => insert(inserting.position, status)}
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
            setDate(dateFor.id, date)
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
