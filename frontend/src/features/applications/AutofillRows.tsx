import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { inputLabel, type AutofillRow, type AutofillState } from '../../domain/autofill'
import { Icon } from '../../ui/Icon'
import styles from './AutofillRows.module.css'

export interface AutofillRowsActions {
  rows: AutofillRow[]
  /** The row whose review form is open. */
  reviewingId?: string
  /** A new application form is open, so no other review can start. */
  draftOpen: boolean
  onReview: (id: string) => void
  onPasteDescription: (id: string, anchor: HTMLElement) => void
  onRemove: (id: string) => void
  onSignIn: () => void
}

type AutofillRowsProps = AutofillRowsActions & {
  /** Takes the place of the row being reviewed. Without it that row stays, for a form that opens over the list. */
  reviewForm?: ReactNode
} & (
    | /** A full-width row of the desktop table per autofill row. */ { layout: 'row'; columns: number }
    | /** A list above the tablet and mobile lists. */ { layout: 'block'; columns?: never }
  )

/** The unsaved rows, above the saved applications whatever the search and status filter. */
export function AutofillRows({ layout, columns, reviewForm, ...actions }: AutofillRowsProps) {
  const waiting = actions.rows.filter((row) => row.state === 'waiting').sort((a, b) => a.queuedAt - b.queuedAt)
  const item = (row: AutofillRow) => <Item row={row} place={waiting.indexOf(row) + 1} actions={actions} />
  const replaced = (row: AutofillRow) => Boolean(reviewForm) && row.id === actions.reviewingId

  if (actions.rows.length === 0) return null
  if (layout === 'row') {
    return (
      <>
        {actions.rows.map((row) =>
          replaced(row) ? (
            <Fragment key={row.id}>{reviewForm}</Fragment>
          ) : (
            <tr key={row.id}>
              <td colSpan={columns} className={styles.cell}>
                <div className={styles.sticky}>{item(row)}</div>
              </td>
            </tr>
          ),
        )}
      </>
    )
  }
  return (
    <ul className={styles.list} aria-label="Unsaved applications">
      {actions.rows.map((row) => (
        <li key={row.id}>{replaced(row) ? reviewForm : item(row)}</li>
      ))}
    </ul>
  )
}

const BADGES: Partial<Record<AutofillState, string>> = {
  'needs-review': 'Needs review',
  'needs-description': 'Needs description',
  failed: 'Failed',
  'signed-out': 'Signed out',
}

function Item({ row, place, actions }: { row: AutofillRow; place: number; actions: AutofillRowsActions }) {
  const { state, suggestion } = row
  const title = suggestion?.role ?? inputLabel(row.input)
  const reviewing = actions.reviewingId === row.id
  const removeLabel = state === 'waiting' ? 'Remove from the queue' : 'Dismiss'
  // Discarding is confirmed in the row itself: the same two buttons turn into No and Yes, so focus stays put.
  const [confirming, setConfirming] = useState(false)
  const asking = confirming && state === 'needs-review' && !reviewing
  const questionId = `${row.id}-discard-question`

  return (
    <div className={`${styles.item} ${state === 'needs-review' ? styles.ready : ''}`}>
      <div className={styles.main}>
        {/* While a link is read, the progress stands alone. */}
        {!(state === 'processing' && row.input.url) && (
          <p className={styles.title}>
            <span className={styles.name}>{title}</span>
            {state === 'needs-review' && <span className={styles.company}>{suggestion?.company ?? 'No company found'}</span>}
            {BADGES[state] && <span className={`${styles.badge} ${state === 'failed' ? styles.badgeFailed : ''}`}>{BADGES[state]}</span>}
          </p>
        )}
        {state === 'processing' ? (
          <Progress row={row} />
        ) : state === 'waiting' ? (
          <p className={styles.detail}>{row.notBefore ? 'Autofill is busy. Trying again shortly…' : `Waiting… · ${place} in line`}</p>
        ) : state === 'needs-review' ? (
          <p className={styles.detail}>{reviewing ? 'Reviewing. Not saved yet.' : 'Not saved yet.'}</p>
        ) : (
          <p className={styles.detail}>{row.message}</p>
        )}
      </div>
      <div className={styles.actions}>
        {asking && (
          <span id={questionId} className={styles.question} role="status">
            Are you sure?
          </span>
        )}
        {state === 'needs-review' && !reviewing && (
          <button
            type="button"
            className={`btn ${styles.choice}`}
            aria-label={asking ? `No, keep ${title}` : `Discard ${title}`}
            aria-describedby={asking ? questionId : undefined}
            onClick={() => setConfirming(!asking)}
          >
            {asking ? 'No' : 'Discard'}
          </button>
        )}
        {state === 'needs-review' && (
          <button
            type="button"
            className={`btn ${asking ? 'btn-destructive' : 'btn-primary'} ${styles.choice}`}
            aria-label={asking ? `Yes, discard ${title}` : `Review ${title}`}
            aria-disabled={(!asking && actions.draftOpen) || undefined}
            data-autofill-review={row.id}
            onClick={() => (asking ? actions.onRemove(row.id) : actions.onReview(row.id))}
          >
            {asking ? 'Yes' : 'Review'}
          </button>
        )}
        {state === 'needs-description' && (
          <button type="button" className="btn" aria-haspopup="dialog" onClick={(event) => actions.onPasteDescription(row.id, event.currentTarget)}>
            Paste description
          </button>
        )}
        {state === 'signed-out' && (
          <button type="button" className="btn" onClick={actions.onSignIn}>
            Sign in
          </button>
        )}
        {state !== 'processing' && state !== 'needs-review' && (
          <button type="button" className={styles.remove} aria-label={`${removeLabel}: ${title}`} title={removeLabel} onClick={() => actions.onRemove(row.id)}>
            <Icon name="close" />
          </button>
        )}
      </div>
    </div>
  )
}

/** After this long the server is probably asking the AI. */
const AI_AFTER_MS = 3000

/** The server sends no progress, so the label and the bar follow the time alone. */
function Progress({ row }: { row: AutofillRow }) {
  // Read once: a row redrawn in another layout carries on where it was.
  const [elapsed] = useState(() => Date.now() - (row.startedAt ?? Date.now()))
  const [long, setLong] = useState(elapsed >= AI_AFTER_MS)
  useEffect(() => {
    if (long) return
    const timer = window.setTimeout(() => setLong(true), AI_AFTER_MS - elapsed)
    return () => window.clearTimeout(timer)
  }, [long, elapsed])
  const label = long ? 'Reading with AI…' : row.input.text ? 'Reading the description…' : 'Reading the page…'

  return (
    <div className={styles.progress}>
      <p className={styles.detail}>{label}</p>
      <div className={styles.track} role="progressbar" aria-label={label}>
        <div className={`${styles.bar} ${row.finishing ? styles.full : ''}`} style={{ animationDelay: `-${elapsed}ms` }} />
      </div>
    </div>
  )
}
