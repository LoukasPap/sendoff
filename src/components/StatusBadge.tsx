import type { Status } from '../types'
import { Icon, type IconName } from './Icon'
import styles from './StatusBadge.module.css'

const dots: Record<Status, IconName> = {
  Applied: 'dot-applied',
  Interview: 'dot-interview',
  Rejected: 'dot-rejected',
  Offer: 'dot-offer',
}

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`${styles.badge} ${styles[status]}`}>
      <Icon name={dots[status]} />
      {status}
    </span>
  )
}
