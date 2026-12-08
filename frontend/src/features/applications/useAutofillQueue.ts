import { useEffect, useRef, useState } from 'react'
import { autofillOwner, loadAutofillRows, requestAutofill, saveAutofillRows } from '../../api/autofill'
import { ApiError } from '../../api/types'
import { MAX_RUNNING, afterAnswer, afterError, newRow, requeue, restoreRow, type AutofillInput, type AutofillRow } from '../../domain/autofill'

/** How long the progress bar takes to fill once the answer is in. */
const FINISH_MS = 250

/**
 * The autofill rows and their line: at most `MAX_RUNNING` requests at once, first in first out.
 * `onSettled` hears of each row that stops waiting for the server.
 */
export function useAutofillQueue(onSettled: (row: AutofillRow) => void) {
  // Fixed for the page: a session that ends must not move the rows to nobody.
  const [owner] = useState(autofillOwner)
  const [rows, setRows] = useState<AutofillRow[]>(() => (owner ? loadAutofillRows(owner).map(restoreRow) : []))
  // Bumped when a row's wait after a busy answer is over.
  const [tick, setTick] = useState(0)
  const running = useRef(new Set<string>())
  const settledRef = useRef(onSettled)
  useEffect(() => {
    settledRef.current = onSettled
  }, [onSettled])

  useEffect(() => {
    if (owner) saveAutofillRows(owner, rows)
  }, [owner, rows])

  useEffect(() => {
    const replace = (id: string, update: (row: AutofillRow) => AutofillRow) =>
      setRows((current) => current.map((row) => (row.id === id ? update(row) : row)))

    async function run(row: AutofillRow) {
      replace(row.id, (current) => ({ ...current, state: 'processing', startedAt: Date.now(), notBefore: undefined }))
      let result: AutofillRow
      try {
        result = afterAnswer(row, await requestAutofill(row.input), Date.now())
      } catch (error) {
        result = afterError(row, error instanceof ApiError ? error.status : 0)
      }
      if (result.state !== 'waiting') {
        replace(row.id, (current) => ({ ...current, finishing: true }))
        await new Promise((resolve) => window.setTimeout(resolve, FINISH_MS))
      }
      running.current.delete(row.id)
      replace(row.id, () => result)
      if (result.state !== 'waiting') settledRef.current(result)
    }

    const now = Date.now()
    const waiting = rows.filter((row) => row.state === 'waiting' && !running.current.has(row.id))
    const ready = waiting.filter((row) => (row.notBefore ?? 0) <= now).sort((a, b) => a.queuedAt - b.queuedAt)
    for (const row of ready.slice(0, Math.max(0, MAX_RUNNING - running.current.size))) {
      running.current.add(row.id)
      void run(row)
    }

    const later = waiting.map((row) => row.notBefore ?? 0).filter((time) => time > now)
    if (later.length === 0) return
    const timer = window.setTimeout(() => setTick((value) => value + 1), Math.min(...later) - now)
    return () => window.clearTimeout(timer)
  }, [rows, tick])

  // Waiting and processing rows are lost work if the page closes now.
  const unfinished = rows.some((row) => row.state === 'waiting' || row.state === 'processing')
  useEffect(() => {
    if (!unfinished) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unfinished])

  return {
    rows,
    add: (input: AutofillInput) => setRows((current) => [...current, newRow(crypto.randomUUID(), input, Date.now())]),
    /** Sends a row again with the job's description, keeping its link. */
    describe: (id: string, text: string) =>
      setRows((current) => current.map((row) => (row.id === id ? requeue(row, { url: row.input.url, text }, Date.now()) : row))),
    remove: (id: string) => setRows((current) => current.filter((row) => row.id !== id)),
  }
}
