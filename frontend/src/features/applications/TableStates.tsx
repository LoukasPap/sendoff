import type { ReactNode } from 'react'
import type { StatusFilter } from '../../domain/types'
import { Icon } from '../../ui/Icon'
import styles from './TableStates.module.css'

const COLUMN_COUNT = 8

/** `row`: a full-width row inside the desktop table. `block`: a plain block for the mobile and tablet lists. */
type Layout = 'row' | 'block'

const EMPTY_BODY = 'Add the first role you’ve applied to and track it from here. Every application, status and note in one place.'

export function EmptyState({ onAdd, layout = 'row', body = EMPTY_BODY }: { onAdd: () => void; layout?: Layout; body?: string }) {
  return (
    <Message
      layout={layout}
      icon={<Icon name="briefcase" />}
      title="Your next chapter starts here"
      body={body}
      action={
        <button type="button" className="btn btn-primary" onClick={onAdd}>
          <Icon name="plus" />
          Add your first application
        </button>
      }
    />
  )
}

export function NoResults({ query, status, onClear, layout = 'row' }: { query: string; status: StatusFilter; onClear: () => void; layout?: Layout }) {
  const trimmed = query.trim()
  const subject = trimmed ? `“${trimmed}”` : `${status} applications`
  return (
    <Message
      layout={layout}
      icon={<Icon name="search" />}
      title={`No results for ${subject}`}
      body={trimmed && status !== 'All' ? `Nothing in ${status} matches your search.` : 'Try a different search or show every status.'}
      action={
        <button type="button" className="btn" onClick={onClear}>
          Clear filters
        </button>
      }
    />
  )
}

export function LoadError({ onRetry, layout = 'row' }: { onRetry: () => void; layout?: Layout }) {
  return (
    <Message
      layout={layout}
      icon={<Icon name="info" />}
      title="Couldn’t load your applications"
      body="Check your connection and try again."
      action={
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          Try again
        </button>
      }
      alert
    />
  )
}

export function LoadingRows() {
  const widths = [62, 48, 40, 56, 44, 78, 52, 12]
  return (
    <>
      <tr>
        <td colSpan={COLUMN_COUNT} className={styles.srOnlyRow}>
          <span className="sr-only" role="status">
            Loading applications…
          </span>
        </td>
      </tr>
      {Array.from({ length: 6 }, (_, row) => (
        <tr key={row} aria-hidden="true">
          {widths.map((width, column) => (
            <td key={column} className={styles.skeletonCell}>
              <span className={styles.skeleton} style={{ width: `${Math.max(28, width - ((row * 7 + column * 3) % 18))}%` }} />
            </td>
          ))}
        </tr>
      ))}
    </>
  )
}

interface MessageProps {
  layout: Layout
  icon: ReactNode
  title: string
  body: string
  action: ReactNode
  alert?: boolean
}

function Message({ layout, icon, title, body, action, alert }: MessageProps) {
  const content = (
    <div className={`${styles.message} ${layout === 'block' ? styles.block : ''}`} role={alert ? 'alert' : undefined}>
      <span className={styles.iconWrap}>{icon}</span>
      <h2 className={styles.title}>{title}</h2>
      <p className={styles.body}>{body}</p>
      {action}
    </div>
  )
  if (layout === 'block') return content
  return (
    <tr>
      <td colSpan={COLUMN_COUNT} className={styles.messageCell}>
        {content}
      </td>
    </tr>
  )
}

/** Placeholder lines for the mobile and tablet lists while the first load runs. */
export function LoadingBlock({ lines = 6 }: { lines?: number }) {
  return (
    <div className={styles.loadingBlock}>
      <span className="sr-only" role="status">
        Loading applications…
      </span>
      {Array.from({ length: lines }, (_, index) => (
        <div key={index} className={styles.loadingLine} aria-hidden="true">
          <span className={styles.skeleton} style={{ width: `${62 - ((index * 11) % 24)}%` }} />
          <span className={styles.skeleton} style={{ width: '18%' }} />
        </div>
      ))}
    </div>
  )
}
