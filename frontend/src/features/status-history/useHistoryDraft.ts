import { useEffect, useState } from 'react'
import { focusWhenReady } from '../../lib/focus'
import { describe } from '../../lib/format'
import { hasDate, historyProblem, newStep, sameHistory } from '../../domain/statusHistory'
import type { Application, Status, StatusStep } from '../../domain/types'
import { useAnnounce } from '../../state/announcer'

export const SAVE_FAILED = 'Couldn’t save the status history. Your changes are still here.'

interface HistoryDraftOptions {
  app: Application
  /** Starts with the Applied step in edit mode. */
  editApplied: boolean
  onSave: (steps: StatusStep[], attempt: number) => Promise<Application>
  onSaved: () => void
  onDirtyChange: (dirty: boolean) => void
}

/**
 * An application's status history being edited: the unsaved steps, which of them are open
 * for editing, and saving them as a whole.
 */
export function useHistoryDraft({ app, editApplied, onSave, onSaved, onDirtyChange }: HistoryDraftOptions) {
  const announce = useAnnounce()
  const [base, setBase] = useState(app.statusHistory)
  const [draft, setDraft] = useState(app.statusHistory)
  const [editingIds, setEditingIds] = useState<Set<string>>(() => new Set(editApplied ? [app.statusHistory[0].id] : []))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const dirty = !sameHistory(draft, base)
  const target = describe(app)

  // Saved elsewhere (another tab, a reload) while nothing here is changed: show the new history.
  if (base !== app.statusHistory && !dirty) {
    setBase(app.statusHistory)
    setDraft(app.statusHistory)
  }

  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  function change(steps: StatusStep[]) {
    setDraft(steps)
    setError(null)
  }

  function toggleEditing(stepId: string) {
    setEditingIds((prev) => {
      const next = new Set(prev)
      if (next.has(stepId)) next.delete(stepId)
      else next.add(stepId)
      return next
    })
  }

  function setStatus(index: number, status: Status) {
    // Negotiation has no date, so switching to it drops the date.
    change(draft.map((step, i) => (i === index ? { ...step, status, date: hasDate(status) ? step.date : null } : step)))
  }

  function setDate(stepId: string, date: string | null) {
    change(draft.map((step) => (step.id === stepId ? { ...step, date } : step)))
  }

  function remove(index: number) {
    const step = draft[index]
    change(draft.filter((_, i) => i !== index))
    announce(`${step.status} step removed. Save changes to keep it removed.`)
    focusWhenReady(`[data-step-edit="${draft[index - 1].id}"]`)
  }

  function insert(position: number, status: Status) {
    const step = newStep(status)
    change([...draft.slice(0, position), step, ...draft.slice(position)])
    if (hasDate(status)) {
      // Opens straight on its date, the one thing left to fill in.
      setEditingIds((prev) => new Set(prev).add(step.id))
      announce(`${status} step added. Pick its date, then save changes.`)
      focusWhenReady(`[data-step-date="${step.id}"]`)
    } else {
      announce(`${status} step added. Save changes to keep it.`)
      focusWhenReady(`[data-step-edit="${step.id}"]`)
    }
  }

  /** The steps ready to save, or null after showing what is wrong with them. */
  function validate(): StatusStep[] | null {
    const problem = historyProblem(draft)
    if (!problem) return draft
    setError(problem)
    return null
  }

  async function save() {
    if (!dirty || saving || !validate()) return
    const next = attempt + 1
    setAttempt(next)
    setSaving(true)
    setError(null)
    try {
      await onSave(draft, next)
      announce(`Status history saved for ${target}.`)
      onSaved()
    } catch {
      setSaving(false)
      setError(SAVE_FAILED)
      announce(`Couldn’t save the status history for ${target}. Retry or cancel.`, 'assertive')
    }
  }

  return { draft, dirty, saving, error, editingIds, toggleEditing, setStatus, setDate, remove, insert, validate, save }
}

export type HistoryDraft = ReturnType<typeof useHistoryDraft>

