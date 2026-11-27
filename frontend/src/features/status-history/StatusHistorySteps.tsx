import { useId, useState } from 'react'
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
import type { HistoryDraft } from './useHistoryDraft'
import styles from './StatusHistoryPanel.module.css'

/** Where a new step goes: the menu that picks its status, anchored to the button that opened it. */
interface InsertTarget {
  anchor: HTMLElement
  position: number
}

interface StatusHistoryStepsProps {
  app: Application
  /** The unsaved history, from `useHistoryDraft`. Whoever owns it saves it. */
  history: HistoryDraft
}

/**
 * The editable steps of one status history, oldest first, with the add and insert menus, the
 * date picker and any problem with the history. Used by the panel under a row and by the
 * mobile edit drawer. The steps stack when their container is narrow.
 */
export function StatusHistorySteps({ app, history }: StatusHistoryStepsProps) {
  const menuId = useId()
  const { draft, error } = history
  const [selectOpenId, setSelectOpenId] = useState<string | null>(null)
  const [dateFor, setDateFor] = useState<StatusStep | null>(null)
  const [inserting, setInserting] = useState<InsertTarget | null>(null)
  const target = describe(app)

  const full = insertBlockedReason(draft)
  const last = draft[draft.length - 1]
  // Before the add button: the days from the last step to today.
  const since = sinceLabel(last, todayISO())

  return (
    <>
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
        <p className={styles.error} role="alert" tabIndex={-1} data-history-error="">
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
    </>
  )
}
