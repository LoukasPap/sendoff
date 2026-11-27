import { cellKey } from '../../lib/focus'
import { describe } from '../../lib/format'
import { FIELDS, type Application, type FieldKey, type FieldValue } from '../../domain/types'
import { StatusHistoryTrigger } from '../status-history/StatusHistoryTrigger'
import styles from './ApplicationsTable.module.css'
import { EditableCell, type CommitVia } from './EditableCell'
import { RowActions, type RowMenuAction } from './RowActions'
import type { PendingEdit } from './useApplications'

export interface ApplicationRowProps {
  app: Application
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
}

/** One application: its editable cells, the status cell that opens the history, and its menu. */
export function ApplicationRow({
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
}: ApplicationRowProps) {
  return (
    <tr className={`${styles.row} ${busy ? styles.busy : ''}`} aria-busy={busy || undefined}>
      {FIELDS.map((field) =>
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
          />
        ),
      )}
      <td className={styles.actionCell}>
        <RowActions
          label={describe(app)}
          open={menuOpen}
          busy={busy}
          dataAttr={{ 'data-row-actions': app.id }}
          onOpen={onOpenMenu}
          onClose={onCloseMenu}
          onSelect={onSelectAction}
        />
      </td>
    </tr>
  )
}
