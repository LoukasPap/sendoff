import type { Application, StatusStep } from '../../domain/types'
import { describe } from '../../lib/format'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { StatusHistoryPanel } from '../status-history/StatusHistoryPanel'
import { JobLinkDialog } from './JobLinkDialog'
import styles from './ApplicationsTable.module.css'
import stacked from './StackedApplications.module.css'
import type { RowControls } from './useRowControls'

const ignoreDirty = () => {}

interface RowHistoryProps {
  app: Application
  controls: RowControls
  onSave: (steps: StatusStep[], attempt: number) => Promise<Application>
  /** `row`: a full-width table row. `block`: a box under a tablet list item. */
  layout: 'row' | 'block'
  /** For `row`: how many columns the table has. */
  columns?: number
}

/** The status history under a row: the open one, and the one still playing its closing animation. */
export function RowHistory({ app, controls, onSave, layout, columns }: RowHistoryProps) {
  const { history } = controls
  return [history.open, history.closing].map((view) => {
    if (view?.id !== app.id) return null
    const closing = view !== history.open
    const panel = (
      <StatusHistoryPanel
        id={closing ? `history-closing-${app.id}` : `history-${app.id}`}
        app={app}
        closing={closing}
        editApplied={view.editApplied}
        onClosed={() => history.finishClosing(view)}
        onSave={onSave}
        onSaved={() => history.show({ next: null })}
        onRequestClose={history.close}
        onDirtyChange={closing ? ignoreDirty : history.trackDirty}
      />
    )
    return layout === 'row' ? (
      <tr key={view.n} className={styles.historyRow}>
        <td colSpan={columns}>{panel}</td>
      </tr>
    ) : (
      <div key={view.n} className={stacked.history}>
        {panel}
      </div>
    )
  })
}

/** The questions asked before losing unsaved history changes or deleting a row, and the job link dialog. */
export function RowDialogs({ controls }: { controls: RowControls }) {
  const { history, deleting, linking } = controls
  return (
    <>
      {history.discarding && (
        <ConfirmDialog
          title="Discard status changes?"
          message="The changes to this status history haven’t been saved."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          destructive
          onConfirm={history.confirmDiscard}
          onCancel={history.keepEditing}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this application?"
          message={`${describe(deleting)} will be permanently removed, including its notes. This can’t be undone.`}
          confirmLabel="Delete"
          cancelLabel="Cancel"
          destructive
          onConfirm={controls.confirmDelete}
          onCancel={controls.cancelDelete}
        />
      )}
      {linking && <JobLinkDialog app={linking} onSave={controls.saveLink} onClose={controls.closeLinking} />}
    </>
  )
}
