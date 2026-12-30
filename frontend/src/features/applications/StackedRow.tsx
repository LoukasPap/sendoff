import type { ReactNode } from 'react'
import { cellKey } from '../../lib/focus'
import { describe } from '../../lib/format'
import type { FieldKey } from '../../domain/types'
import { StatusHistoryTrigger } from '../status-history/StatusHistoryTrigger'
import type { ApplicationRowProps } from './ApplicationRow'
import { EditableCell } from './EditableCell'
import { MovedNote } from './MovedNote'
import movedStyles from './MovedNote.module.css'
import { RowActions } from './RowActions'
import { StaleWarning } from './StaleWarning'
import styles from './StackedApplications.module.css'

interface StackedRowProps extends ApplicationRowProps {
  /** The status history, shown under the row while it is open. */
  children?: ReactNode
}

/**
 * Tablet: one application as a list item. A summary line (role and company, status, salary,
 * date applied, warning, menu), then Found at, Recruiter and Notes. The board settings can
 * hide date applied, Found at, Recruiter and Notes. Every field is edited in place, as on desktop.
 */
export function StackedRow({
  app,
  fields,
  stale,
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
  movedTo,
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
      link={field === 'role' ? app.url : undefined}
    />
  )
  const shows = (field: FieldKey) => fields.includes(field)

  return (
    <li
      className={`${styles.row} ${busy ? styles.busy : ''} ${movedTo ? movedStyles.moved : ''}`}
      aria-label={describe(app)}
      aria-busy={busy || undefined}
      inert={movedTo !== undefined}
    >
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
        {shows('dateApplied') && cell('dateApplied', styles.dateField)}
        <div className={styles.actions}>
          {stale !== null && (
            <StaleWarning
              days={stale}
              label={describe(app)}
              historyOpen={historyOpen}
              historyId={`history-${app.id}`}
              onToggleHistory={onToggleHistory}
            />
          )}
          <RowActions
            label={describe(app)}
            url={app.url}
            open={menuOpen}
            busy={busy}
            dataAttr={{ 'data-row-actions': app.id }}
            onOpen={onOpenMenu}
            onClose={onCloseMenu}
            onSelect={onSelectAction}
          />
        </div>
      </div>
      {shows('foundAt') && (
        <div className={styles.foundAt}>
          <span className={styles.foundLabel} aria-hidden="true">
            Found at
          </span>
          {cell('foundAt', styles.foundField)}
        </div>
      )}
      {shows('recruiter') && (
        <div className={styles.foundAt}>
          <span className={styles.foundLabel} aria-hidden="true">
            Recruiter
          </span>
          {cell('recruiter', styles.foundField)}
        </div>
      )}
      {shows('notes') && cell('notes', styles.notesField)}
      {movedTo ? <MovedNote status={movedTo} /> : children}
    </li>
  )
}
