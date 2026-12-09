import type { Status } from '../../domain/types'
import { Icon, type IconName } from '../../ui/Icon'
import styles from './StatusBadge.module.css'

const dots: Record<Status, IconName> = {
  Applied: 'dot-applied',
  Interview: 'dot-interview',
  Offer: 'dot-offer',
  Negotiation: 'dot-negotiation',
  Rejected: 'dot-rejected',
  Accepted: 'dot-accepted',
}

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`${styles.badge} ${styles[status]}`}>
      <Icon name={dots[status]} tint />
      {status}
    </span>
  )
}
