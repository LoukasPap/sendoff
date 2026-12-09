import { cellKey } from '../../lib/focus'
import { describe } from '../../lib/format'
import type { Application, FieldKey, FieldValue, Status } from '../../domain/types'
import { StatusHistoryTrigger } from '../status-history/StatusHistoryTrigger'
import styles from './ApplicationsTable.module.css'
import { EditableCell, type CommitVia } from './EditableCell'
import { MovedNote } from './MovedNote'
import movedStyles from './MovedNote.module.css'
import { RowActions, type RowMenuAction } from './RowActions'
import { StaleWarning } from './StaleWarning'
import type { PendingEdit } from './useApplications'

export interface ApplicationRowProps {
  app: Application
  /** The shown fields in screen order; the board settings can hide some. */
  fields: readonly FieldKey[]
  /** Days without a status change, once they reach the board's reminder period; otherwise null. */
  stale: number | null
  busy: boolean
  /** The cell being edited in this row, if any. */
  editingField: FieldKey | null
  pendingFor: (field: FieldKey) => PendingEdit | undefined
  historyOpen: boolean
  menuOpen: boolean
  onToggleHistory: () => void
  onStartEdit: (field: FieldKey) => void
  onCommit: (field: FieldKey, value: FieldValue, via: CommitVia) => void
  onCancel: (field: FieldKey, restoreFocus: boolean) => void
  onRetry: (field: FieldKey) => void
  onDiscard: (field: FieldKey) => void
  /** From the "Date applied" cell, which is changed in the status history. */
  onEditDateApplied: () => void
  onOpenMenu: () => void
  onCloseMenu: () => void
  onSelectAction: (action: RowMenuAction) => void
  /** Set when the status changed away from the status tab: the row greys out under a note. */
  movedTo?: Status
  /** Every other row gets a tint. Counted by the table, so it holds when a history opens below a row. */
  striped?: boolean
}

/** One application: its editable cells, the status cell that opens the history, and its menu. */
export function ApplicationRow({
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
  striped,
}: ApplicationRowProps) {
  return (
    <tr
      className={`${styles.row} ${striped ? styles.striped : ''} ${historyOpen || editingField ? styles.active : ''} ${busy ? styles.busy : ''} ${movedTo ? movedStyles.moved : ''}`}
      aria-busy={busy || undefined}
      inert={movedTo !== undefined}
    >
      {fields.map((field) =>
        field === 'status' ? (
          <td key={field} className={styles.statusCell}>
            <StatusHistoryTrigger
              app={app}
              expanded={historyOpen}
              controls={`history-${app.id}`}
              dataAttr={{ 'data-cell': cellKey(app.id, field) }}
              onToggle={onToggleHistory}
            />
          </td>
        ) : (
          <EditableCell
            key={field}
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
        ),
      )}
      <td className={styles.actionCell}>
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
        {movedTo && <MovedNote status={movedTo} />}
      </td>
    </tr>
  )
}
