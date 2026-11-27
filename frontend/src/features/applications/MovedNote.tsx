import type { Status } from '../../domain/types'
import { StatusBadge } from '../status-history/StatusBadge'
import styles from './MovedNote.module.css'

/**
 * Covers a row whose status changed away from the status tab being viewed. The row stays, greyed
 * out, until the filter changes, so it doesn't vanish from under the user.
 */
export function MovedNote({ status }: { status: Status }) {
  return (
    <span className={styles.veil}>
      <span className={styles.note}>
        Moved to <StatusBadge status={status} />
      </span>
    </span>
  )
}
