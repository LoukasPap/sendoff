import { Modal } from './Modal'

interface ConfirmDialogProps {
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  /** Styles the confirm button red for actions that can't be undone. */
  destructive?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({ title, message, confirmLabel, cancelLabel, destructive, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Modal
      title={title}
      description={message}
      onClose={onCancel}
      initialFocus="[data-autofocus]"
      width={400}
      footer={
        <>
          <button type="button" className="btn" data-autofocus onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className={`btn ${destructive ? 'btn-destructive' : 'btn-primary'}`} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </>
      }
    />
  )
}
