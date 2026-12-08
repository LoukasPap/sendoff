import { useId } from 'react'
import { describe } from '../../lib/format'
import type { DraftPrefill } from '../../domain/autofill'
import type { Application, ApplicationDraft } from '../../domain/types'
import { BottomDrawer } from '../../ui/BottomDrawer'
import { StatusHistorySteps } from '../status-history/StatusHistorySteps'
import { useHistoryDraft } from '../status-history/useHistoryDraft'
import { ApplicationForm, type FormHistory } from './ApplicationForm'
import styles from './ApplicationFormDrawer.module.css'

interface ApplicationFormDrawerProps {
  /** The record being edited. Without it the drawer adds a new application. */
  app?: Application
  /** Adding: what autofill found, to review before saving. */
  prefill?: DraftPrefill
  onCreate?: (draft: ApplicationDraft, attempt: number) => Promise<Application>
  onUpdate?: (patch: Partial<ApplicationDraft>, attempt: number) => Promise<Application>
  onDone: (result: Application | null) => void
  onCancel: () => void
}

const noop = () => {}

/**
 * Mobile: the New application / Edit application drawer. Editing also changes the status
 * history, below Notes, and saves it with the fields in one request. It closes only once
 * everything is saved.
 */
export function ApplicationFormDrawer(props: ApplicationFormDrawerProps) {
  return props.app ? <EditDrawer {...props} app={props.app} /> : <FormDrawer {...props} />
}

function EditDrawer(props: ApplicationFormDrawerProps & { app: Application }) {
  const { app, onUpdate } = props
  const headingId = useId()
  // The form saves the steps itself, with the fields, so the draft's own save is never used.
  const history = useHistoryDraft({
    app,
    editApplied: false,
    onSave: (statusHistory, attempt) => onUpdate!({ statusHistory }, attempt),
    onSaved: noop,
    onDirtyChange: noop,
  })

  return (
    <FormDrawer
      {...props}
      history={{
        dirty: history.dirty,
        validate: history.validate,
        editor: (
          <section className={styles.history} aria-labelledby={headingId}>
            <h3 id={headingId} className={styles.historyTitle}>
              Status history <span className={styles.historyHint}>· Oldest first</span>
            </h3>
            <StatusHistorySteps app={app} history={history} />
          </section>
        ),
      }}
    />
  )
}

function FormDrawer({ app, prefill, onCreate, onUpdate, onDone, onCancel, history }: ApplicationFormDrawerProps & { history?: FormHistory }) {
  const titleId = useId()
  const introId = useId()

  return (
    <ApplicationForm layout="sheet" app={app} prefill={prefill} onCreate={onCreate} onUpdate={onUpdate} onDone={onDone} onCancel={onCancel} history={history}>
      {({ fields, actions, requestCancel }) => (
        <BottomDrawer
          labelledBy={titleId}
          describedBy={introId}
          closeLabel={app ? 'Close without saving' : 'Close without adding'}
          onClose={requestCancel}
          initialFocus='[data-draft="role"]'
          note="Changes are saved when you confirm an edit."
          heading={
            <h2 id={titleId} className={styles.title}>
              {app ? 'Edit application' : prefill ? 'Review application' : 'New application'}
            </h2>
          }
          actions={actions}
        >
          <p id={introId} className={styles.intro}>
            {app ? `${describe(app)}.` : 'Role and company are required.'}
          </p>
          {fields}
        </BottomDrawer>
      )}
    </ApplicationForm>
  )
}
