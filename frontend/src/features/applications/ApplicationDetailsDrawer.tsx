import { useId, useState } from 'react'
import { formatDate } from '../../lib/dates'
import { formatSalary, linkLabel, pluralise } from '../../lib/format'
import { useSalaryPeriod } from '../../state/salaryPeriod'
import { hasDate } from '../../domain/statusHistory'
import type { Application } from '../../domain/types'
import { BottomDrawer } from '../../ui/BottomDrawer'
import { Icon } from '../../ui/Icon'
import { StatusBadge } from '../status-history/StatusBadge'
import styles from './ApplicationDetailsDrawer.module.css'
import type { RowAction } from './useApplications'

interface ApplicationDetailsDrawerProps {
  app: Application
  /** Days without a status change, once they reach the board's reminder period; otherwise null. */
  stale: number | null
  /** The archive or delete request in flight for this record, if any. */
  busy?: RowAction
  /** Why the last archive or delete failed. */
  error: string | null
  onEdit: () => void
  onArchive: () => void
  onDelete: () => void
  onClose: () => void
  /** Preview mode: only the heading shows and the list behind stays usable. */
  peeked: boolean
  onPeekedChange: (peeked: boolean) => void
}

/**
 * Mobile: every detail of one application, its latest status (the full history on request),
 * and Edit, Archive and Delete.
 * Dragging it down shrinks it to a preview of the heading; dragging further closes it.
 */
export function ApplicationDetailsDrawer({
  app,
  stale,
  busy,
  error,
  onEdit,
  onArchive,
  onDelete,
  onClose,
  peeked,
  onPeekedChange,
}: ApplicationDetailsDrawerProps) {
  const titleId = useId()
  const { period } = useSalaryPeriod()
  const historyId = useId()
  const stepsId = useId()
  const [expanded, setExpanded] = useState(false)
  const steps = app.statusHistory
  const details: [string, string][] = [
    [`Salary · EUR / ${period}`, formatSalary(app.salary, app.salaryMax, period)],
    ['Found at', app.foundAt || '—'],
    // The name with the email under it, whichever there is.
    ['Recruiter', [app.recruiterName, app.recruiterEmail].filter(Boolean).join('\n') || '—'],
  ]

  return (
    <BottomDrawer
      labelledBy={titleId}
      closeLabel="Close details"
      onClose={onClose}
      peeked={peeked}
      onPeekedChange={onPeekedChange}
      note="Your applications are private."
      heading={
        <>
          <p className={styles.company}>{app.company}</p>
          <h2 id={titleId} className={styles.role}>
            {app.role}
          </h2>
        </>
      }
      actions={
        <div className={styles.actions} aria-busy={busy ? true : undefined}>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <button type="button" className={`btn btn-primary ${styles.edit}`} onClick={onEdit} disabled={Boolean(busy)} data-drawer-action="edit">
            Edit application
          </button>
          <div className={styles.secondary}>
            <button type="button" className={`btn ${styles.archive}`} onClick={onArchive} aria-disabled={busy ? true : undefined} data-drawer-action="archive">
              {busy === 'archive' ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  Archiving…
                </>
              ) : (
                'Archive'
              )}
            </button>
            <button type="button" className={`btn ${styles.delete}`} onClick={onDelete} aria-disabled={busy ? true : undefined} data-drawer-action="delete">
              {busy === 'delete' ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  Deleting…
                </>
              ) : (
                'Delete'
              )}
            </button>
          </div>
        </div>
      }
    >
      <section className={styles.history} aria-labelledby={historyId}>
        <div className={styles.historyHead}>
          <h3 id={historyId} className={styles.label}>
            Status
          </h3>
          {steps.length > 1 && (
            <button
              type="button"
              className={styles.expand}
              aria-expanded={expanded}
              aria-controls={stepsId}
              onClick={() => setExpanded(!expanded)}
              data-drawer-action="history"
            >
              {expanded ? 'Hide full history' : 'Show full history'}
              <span className={styles.chevron} aria-hidden="true" />
            </button>
          )}
        </div>
        {/* Oldest first, so the latest stays at the bottom. The earlier steps fold away. */}
        <ol id={stepsId} className={`${styles.steps} ${expanded ? styles.open : ''}`}>
          {steps.map((step, index) => {
            const latest = index === steps.length - 1
            return (
              <li key={step.id} className={latest ? styles.latest : styles.earlier} inert={(!latest && !expanded) || undefined}>
                <div className={styles.fold}>
                  <div className={styles.step}>
                    <StatusBadge status={step.status} />
                    {hasDate(step.status) && (
                      <span className={`${styles.stepDate} ${step.date ? '' : styles.empty}`}>{step.date ? formatDate(step.date) : 'No date'}</span>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
        {stale !== null && (
          <p className={styles.stale}>
            <Icon name="alert" />
            No status change in {pluralise(stale, 'day')}. Edit the application to add the next step.
          </p>
        )}
      </section>
      <dl className={styles.details}>
        {details.map(([label, value]) => (
          // The recruiter takes the full width, so an email rarely has to wrap.
          <div key={label} className={`${styles.detail} ${label === 'Recruiter' ? styles.wide : ''}`}>
            <dt className={styles.label}>{label}</dt>
            <dd className={`${styles.value} ${value === '—' ? styles.empty : ''}`}>{value}</dd>
          </div>
        ))}
        <div className={styles.detail}>
          <dt className={styles.label}>Job posting</dt>
          <dd className={`${styles.value} ${app.url ? '' : styles.empty}`}>
            {app.url ? (
              <a className={styles.link} href={app.url} target="_blank" rel="noopener noreferrer">
                {linkLabel(app.url)}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div className={`${styles.detail} ${styles.wide}`}>
          <dt className={styles.label}>Notes</dt>
          <dd className={`${styles.notesValue} ${app.notes ? '' : styles.empty}`}>{app.notes || 'No notes yet.'}</dd>
        </div>
      </dl>
    </BottomDrawer>
  )
}
