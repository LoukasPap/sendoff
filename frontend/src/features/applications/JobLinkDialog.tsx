import { useId, useRef, useState, type FormEvent } from 'react'
import { describe } from '../../lib/format'
import { validateLink } from '../../domain/validation'
import type { Application } from '../../domain/types'
import { Modal } from '../../ui/Modal'
import form from './ApplicationForm.module.css'

interface JobLinkDialogProps {
  app: Application
  /** Rejects on failure; the dialog then keeps the link and offers Retry. */
  onSave: (url: string, attempt: number) => Promise<Application>
  /** `saved` is the updated record, or null when nothing changed or the user cancelled. */
  onClose: (saved: Application | null) => void
}

/** Adds, changes or removes the link to an application's job posting. */
export function JobLinkDialog({ app, onSave, onClose }: JobLinkDialogProps) {
  const inputId = useId()
  const errorId = useId()
  const [value, setValue] = useState(app.url ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const attempt = useRef(0)
  const hadLink = Boolean(app.url)

  async function save(url: string) {
    if (saving) return
    if (url === (app.url ?? '')) {
      onClose(null)
      return
    }
    setSaving(true)
    setError(null)
    attempt.current += 1
    try {
      onClose(await onSave(url, attempt.current))
    } catch {
      setSaving(false)
      setFailed(true)
      setError('Couldn’t save the link. Check your connection and try again.')
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const result = validateLink(value)
    if (!result.ok) {
      setError(result.message)
      return
    }
    void save(result.value)
  }

  return (
    <Modal
      title={hadLink ? 'Edit job link' : 'Add job link'}
      description={describe(app)}
      width={420}
      initialFocus="input"
      onClose={() => {
        if (!saving) onClose(null)
      }}
      footer={
        <>
          {hadLink && (
            <button type="button" className="btn" style={{ marginRight: 'auto' }} disabled={saving} onClick={() => void save('')}>
              Remove link
            </button>
          )}
          <button type="button" className="btn" disabled={saving} onClick={() => onClose(null)}>
            Cancel
          </button>
          <button type="submit" form={inputId + '-form'} className="btn btn-primary" aria-disabled={saving || undefined}>
            {saving ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Saving…
              </>
            ) : failed ? (
              'Retry'
            ) : (
              'Save'
            )}
          </button>
        </>
      }
    >
      <form id={inputId + '-form'} className={form.field} noValidate onSubmit={submit}>
        <label htmlFor={inputId} className={form.label}>
          Link to the job posting
        </label>
        <input
          id={inputId}
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://"
          className={`${form.control} ${error ? form.invalid : ''}`}
          value={value}
          readOnly={saving}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            setValue(event.target.value)
            setError(null)
            setFailed(false)
          }}
        />
        {error && (
          <p id={errorId} className={form.error} role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
