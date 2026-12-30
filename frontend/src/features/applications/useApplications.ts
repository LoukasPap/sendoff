import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../api'
import { hasTokens } from '../../api/auth'
import { discardGuestApplications, guestApplicationCount, importGuestApplications } from '../../api/importGuest'
import { withAppliedDate } from '../../domain/statusHistory'
import type { Application, ApplicationDraft, FieldKey, FieldValue, RecruiterContact, SalaryRange, StatusStep } from '../../domain/types'

export type LoadState = 'loading' | 'error' | 'ready'

export type RowAction = 'archive' | 'delete'

export interface ImportResult {
  kind: 'success' | 'error'
  /** How many applications were added (success only). */
  count: number
}

/**
 * A cell edit that has been committed but not yet persisted. It lives in the store, not
 * in the editor, so a failed save keeps its draft even if the editor is no longer focused.
 */
export interface PendingEdit {
  id: string
  field: FieldKey
  value: FieldValue
  phase: 'saving' | 'error'
  attempt: number
  error?: string
}

export const pendingKey = (id: string, field: FieldKey) => `${id}:${field}`

const SAVE_FAILED = 'Couldn’t save. Check your connection and try again.'

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const next = { ...record }
  delete next[key]
  return next
}

export function useApplications() {
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [allItems, setItems] = useState<Application[]>([])
  // The latest records, for building a write from the current history.
  const itemsRef = useRef(allItems)
  useEffect(() => {
    itemsRef.current = allItems
  }, [allItems])
  const [rowBusy, setRowBusy] = useState<Record<string, RowAction>>({})
  const rowBusyRef = useRef(rowBusy)
  const rowAttempts = useRef<Record<string, number>>({})
  // What happened to the browser's applications on sign-in. A new object each time, so the
  // page can announce a repeat of the same outcome.
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  // How many applications saved in this browser are waiting for the user to add or discard them.
  const [guestPrompt, setGuestPrompt] = useState<number | null>(null)
  const [guestBusy, setGuestBusy] = useState(false)
  const [pending, setPendingState] = useState<Record<string, PendingEdit>>({})
  const pendingRef = useRef(pending)
  // Archived records are kept by the API but never shown, so the rest of the app only sees these.
  const items = useMemo(() => allItems.filter((app) => !app.archived), [allItems])
  const loadToken = useRef(0)
  const loadAttempt = useRef(1)

  const updatePending = useCallback((update: (prev: Record<string, PendingEdit>) => Record<string, PendingEdit>) => {
    setPendingState((prev) => {
      const next = update(prev)
      pendingRef.current = next
      return next
    })
  }, [])

  const load = useCallback(async (attempt: number) => {
    const token = ++loadToken.current
    try {
      let data = await api.list(attempt)
      if (token !== loadToken.current) return

      // Someone who just signed in may have applications saved in this browser from before.
      const guest = hasTokens() ? guestApplicationCount() : 0
      if (guest > 0) {
        if (data.length > 0) {
          // The account has its own applications, so what to do with these is the user's call.
          setGuestPrompt(guest)
        } else {
          // A new account: nothing to merge with, so there is nothing to ask. A failure here must
          // not hide the list; the applications stay in the browser and the next load tries again.
          let count = 0
          try {
            count = await importGuestApplications()
          } catch {
            if (token === loadToken.current) setImportResult({ kind: 'error', count: 0 })
          }
          if (count > 0) {
            data = await api.list(attempt)
            if (token === loadToken.current) setImportResult({ kind: 'success', count })
          }
        }
      }

      if (token !== loadToken.current) return
      setItems(data)
      setLoadState('ready')
    } catch {
      if (token === loadToken.current) setLoadState('error')
    }
  }, [])

  /** The user chose to bring the browser's applications into the account. */
  const importGuest = useCallback(async () => {
    setGuestBusy(true)
    try {
      const count = await importGuestApplications()
      setItems(await api.list(1))
      setImportResult({ kind: 'success', count })
    } catch {
      setImportResult({ kind: 'error', count: 0 })
    } finally {
      setGuestBusy(false)
      setGuestPrompt(null)
    }
  }, [])

  const discardGuest = useCallback(() => {
    discardGuestApplications()
    setGuestPrompt(null)
  }, [])

  /** Closes the question without answering it: the applications stay here until the next visit. */
  const postponeGuest = useCallback(() => setGuestPrompt(null), [])

  useEffect(() => {
    // Initial fetch: the state it sets arrives after the awaited request, not synchronously.
    // oxlint-disable-next-line react/set-state-in-effect
    void load(1)
  }, [load])

  const reload = useCallback(() => {
    loadAttempt.current += 1
    setLoadState('loading')
    void load(loadAttempt.current)
  }, [load])

  /** Persists one field. Resolves true on success; on failure the draft stays pending with a retry. */
  const saveField = useCallback(
    async (id: string, field: FieldKey, value: FieldValue): Promise<boolean> => {
      const key = pendingKey(id, field)
      const existing = pendingRef.current[key]
      if (existing?.phase === 'saving') return false
      const attempt = existing ? existing.attempt + 1 : 1

      updatePending((prev) => ({ ...prev, [key]: { id, field, value, phase: 'saving', attempt } }))
      try {
        const current = itemsRef.current.find((app) => app.id === id)
        if (!current) throw new Error('Unknown application')
        // The date applied is the Applied step's date; the status is edited as a whole history;
        // a salary goes as both ends in one request, so the range changes together, and so do
        // the recruiter's name and email.
        const patch: Partial<ApplicationDraft> =
          field === 'dateApplied'
            ? { statusHistory: withAppliedDate(current.statusHistory, value as string | null) }
            : field === 'salary' || field === 'recruiter'
              ? (value as SalaryRange | RecruiterContact)
              : { [field]: value }
        const updated = await api.update(id, patch, attempt)
        setItems((prev) => prev.map((app) => (app.id === id ? updated : app)))
        updatePending((prev) => without(prev, key))
        return true
      } catch {
        updatePending((prev) => ({
          ...prev,
          [key]: { id, field, value, phase: 'error', attempt, error: SAVE_FAILED },
        }))
        return false
      }
    },
    [updatePending],
  )

  /**
   * Replaces a record's whole status history. Rejects on failure so the history panel can keep
   * the user's changes and offer Retry; `attempt` grows with each retry.
   */
  const saveHistory = useCallback(async (id: string, statusHistory: StatusStep[], attempt: number): Promise<Application> => {
    const updated = await api.update(id, { statusHistory }, attempt)
    setItems((prev) => prev.map((app) => (app.id === id ? updated : app)))
    return updated
  }, [])

  const discardPending = useCallback(
    (id: string, field: FieldKey) => updatePending((prev) => without(prev, pendingKey(id, field))),
    [updatePending],
  )

  /**
   * Archives or deletes a whole record. The list (and so every count) changes only after the
   * request succeeds; on failure the record stays as it was. Resolves true on success.
   */
  const runRowAction = useCallback(
    async (id: string, action: RowAction): Promise<boolean> => {
      if (rowBusyRef.current[id]) return false
      const key = `${id}:${action}`
      const attempt = (rowAttempts.current[key] ?? 0) + 1
      rowAttempts.current[key] = attempt

      const setBusy = (value: RowAction | null) => {
        const next = { ...rowBusyRef.current }
        if (value) next[id] = value
        else delete next[id]
        rowBusyRef.current = next
        setRowBusy(next)
      }

      setBusy(action)
      try {
        if (action === 'archive') {
          const archived = await api.archive(id, attempt)
          setItems((prev) => prev.map((app) => (app.id === id ? archived : app)))
        } else {
          await api.remove(id, attempt)
          setItems((prev) => prev.filter((app) => app.id !== id))
        }
        delete rowAttempts.current[key]
        updatePending((prev) => Object.fromEntries(Object.entries(prev).filter(([, edit]) => edit.id !== id)))
        return true
      } catch {
        return false
      } finally {
        setBusy(null)
      }
    },
    [updatePending],
  )

  const archiveApplication = useCallback((id: string) => runRowAction(id, 'archive'), [runRowAction])
  const deleteApplication = useCallback((id: string) => runRowAction(id, 'delete'), [runRowAction])

  /**
   * Saves several fields of one record in a single request (the mobile edit drawer). Rejects
   * on failure so the drawer can keep the edits and offer Retry. Any failed inline edit of a
   * field this patch covers is superseded and dropped.
   */
  const updateApplication = useCallback(
    async (id: string, patch: Partial<ApplicationDraft>, attempt: number): Promise<Application> => {
      const updated = await api.update(id, patch, attempt)
      setItems((prev) => prev.map((app) => (app.id === id ? updated : app)))
      // Two columns are saved as two properties each.
      const columnOf: Record<string, string> = { salaryMax: 'salary', recruiterName: 'recruiter', recruiterEmail: 'recruiter' }
      const fields = Object.keys(patch).map((key) => columnOf[key] ?? key)
      updatePending((prev) =>
        Object.fromEntries(Object.entries(prev).filter(([, edit]) => edit.id !== id || !fields.includes(edit.field))),
      )
      return updated
    },
    [updatePending],
  )

  /** Rejects on failure so the draft row can keep its values and offer Retry. */
  const createApplication = useCallback(async (draft: ApplicationDraft, attempt: number): Promise<Application> => {
    const created = await api.create(draft, attempt)
    setItems((prev) => [...prev, created])
    return created
  }, [])

  return {
    loadState,
    items,
    importResult,
    guestPrompt,
    guestBusy,
    importGuest,
    discardGuest,
    postponeGuest,
    pending,
    rowBusy,
    reload,
    saveField,
    saveHistory,
    discardPending,
    updateApplication,
    createApplication,
    archiveApplication,
    deleteApplication,
  }
}

export type ApplicationsStore = ReturnType<typeof useApplications>
