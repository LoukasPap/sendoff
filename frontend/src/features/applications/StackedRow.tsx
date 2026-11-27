import type { ReactNode } from 'react'
import { cellKey } from '../../lib/focus'
import { describe } from '../../lib/format'
import type { FieldKey } from '../../domain/types'
import { StatusHistoryTrigger } from '../status-history/StatusHistoryTrigger'
import type { ApplicationRowProps } from './ApplicationRow'
import { EditableCell } from './EditableCell'
import { RowActions } from './RowActions'
import styles from './StackedApplications.module.css'

interface StackedRowProps extends ApplicationRowProps {
  /** The status history, shown under the row while it is open. */
  children?: ReactNode
}

/**
 * Tablet: one application as a list item. A summary line (role and company, status, salary,
 * date applied, menu), then Found at and Notes. Every field is edited in place, as on desktop.
 */
export function StackedRow({
  app,
  busy,
  editingField,
  pendingFor,
  historyOpen,
  menuOpen,
  onToggleHistory,
  onStartEdit,
  onCommit,
  onCancel,
  onRetry,
  onDiscard,
  onEditDateApplied,
  onOpenMenu,
  onCloseMenu,
  onSelectAction,
  children,
}: StackedRowProps) {
  const cell = (field: Exclude<FieldKey, 'status'>, className: string) => (
    <EditableCell
      variant="stacked"
      className={className}
      app={app}
      field={field}
      editing={editingField === field}
      pending={pendingFor(field)}
      onStartEdit={() => onStartEdit(field)}
      onCommit={(value, via) => onCommit(field, value, via)}
      onCancel={(restoreFocus) => onCancel(field, restoreFocus)}
      onRetry={() => onRetry(field)}
      onDiscard={() => onDiscard(field)}
      onOpenHistory={onEditDateApplied}
    />
  )

  return (
    <li className={`${styles.row}${busy ? styles.busy : ''}`} aria-label={describe(app)} aria-busy={busy || undefined}>
      <div className={styles.summary}>
        <div className={styles.identity}>
          {cell('role', styles.roleField)}
          {cell('company', styles.companyField)}
        </div>
        <div className={styles.statusField}>
          <StatusHistoryTrigger
            app={app}
            expanded={historyOpen}
            controls={`history-${app.id}`}
            dataAttr={{ 'data-cell': cellKey(app.id, 'status') }}
            onToggle={onToggleHistory}
          />
        </div>
        {cell('salary', styles.salaryField)}
        {cell('dateApplied', styles.dateField)}
        <div className={styles.actions}>
          <RowActions
            label={describe(app)}
            open={menuOpen}
            busy={busy}
            dataAttr={{ 'data-row-actions': app.id }}
            onOpen={onOpenMenu}
            onClose={onCloseMenu}
            onSelect={onSelectAction}
          />
        </div>
      </div>
      <div className={styles.foundAt}>
        <span className={styles.foundLabel} aria-hidden="true">
          Found at
        </span>
        {cell('foundAt', styles.foundField)}
      </div>
      {cell('notes', styles.notesField)}
      {children}
    </li>
  )
}
