import { ulid } from 'ulid'
import { z } from 'zod'

/**
 * An application's status is a history of steps, oldest first. The first step is always
 * Applied; Accepted and Rejected end it. The current status is the last step, and the
 * date applied is the first step's date.
 */
export const STATUSES = ['Applied', 'Interview', 'Waiting', 'Offer', 'Rejected', 'Accepted'] as const
export type Status = (typeof STATUSES)[number]

/** Statuses that end an application: no step can come after them. */
export const FINAL_STATUSES: readonly Status[] = ['Accepted', 'Rejected']

/** The most steps one history may have. */
export const MAX_STEPS = 20

export const dateSchema = z.iso.date('Enter a valid date.')

const stepSchema = z.object({
  /** Stable within the history, so the UI and later features can point at one step. Made by the server when missing. */
  id: z.string().trim().min(1).max(40).optional(),
  status: z.enum(STATUSES),
  /** Optional. Dates out of order are allowed; the UI shows a warning. */
  date: dateSchema.nullable(),
})

export const statusHistorySchema = z
  .array(stepSchema)
  .min(1, 'The history needs the Applied step.')
  .max(MAX_STEPS, `At most ${MAX_STEPS} steps.`)
  .superRefine((steps, ctx) => {
    const issue = (index: number, message: string) => ctx.addIssue({ code: 'custom', path: [index, 'status'], message })
    const last = steps.length - 1
    steps.forEach((step, index) => {
      if (index === 0 && step.status !== 'Applied') issue(index, 'The first step must be Applied.')
      if (index > 0 && step.status === 'Applied') issue(index, 'Only the first step can be Applied.')
      if (FINAL_STATUSES.includes(step.status) && index !== last) issue(index, `${step.status} must be the last step.`)
      if (step.status === 'Accepted' && !steps.slice(0, index).some((earlier) => earlier.status === 'Offer'))
        issue(index, 'Accepted needs an Offer before it.')
    })
    const ids = steps.map((step) => step.id).filter(Boolean)
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: 'Step ids must be unique.' })
  })
  .transform((steps) => steps.map(({ id, status, date }) => ({ id: id ?? ulid(), status, date })))

export type StatusStep = z.output<typeof statusHistorySchema>[number]

/** The single status and date applied the API had before histories. */
export interface LegacyStatus {
  status?: Status
  dateApplied?: string | null
}

/**
 * The history a single status stands for: Applied with the date applied, then the status
 * itself unless it is Applied. `ids` makes the result repeatable for rows read from the table.
 */
export function historyFrom(
  { status = 'Applied', dateApplied = null }: LegacyStatus,
  ids: [string, string] = [ulid(), ulid()],
): StatusStep[] {
  const applied: StatusStep = { id: ids[0], status: 'Applied', date: dateApplied }
  return status === 'Applied' ? [applied] : [applied, { id: ids[1], status, date: null }]
}

/**
 * Applies a write from a client that still sends a single status (and date applied) to a
 * history. A new status is added as a step; it replaces the last step when that one is final,
 * and Applied goes back to just the first step. The result still has to pass the schema.
 */
export function applyLegacyStatus(history: StatusStep[], { status, dateApplied }: LegacyStatus): StatusStep[] {
  let steps = [...history]
  if (dateApplied !== undefined) steps[0] = { ...steps[0], date: dateApplied }
  const last = steps[steps.length - 1]
  if (status === undefined || status === last.status) return steps
  if (status === 'Applied') return [steps[0]]
  const step: StatusStep = { id: ulid(), status, date: null }
  if (FINAL_STATUSES.includes(last.status) && steps.length > 1) steps = [...steps.slice(0, -1), step]
  else steps.push(step)
  return steps
}

/** The current status and date applied, read from a history. */
export function summarize(history: StatusStep[]): { status: Status; dateApplied: string | null } {
  return { status: history[history.length - 1].status, dateApplied: history[0].date }
}

/**
 * A stored row in today's shape. Rows saved before histories have `status` and
 * `dateApplied` instead; they are converted here, with fixed step ids so every read agrees.
 */
export function withStatusHistory<T extends Record<string, unknown>>(
  row: T,
): Omit<T, 'status' | 'dateApplied' | 'statusHistory'> & { statusHistory: StatusStep[] } {
  const { status, dateApplied, statusHistory, ...rest } = row
  return {
    ...rest,
    statusHistory: Array.isArray(statusHistory)
      ? (statusHistory as StatusStep[])
      : historyFrom({ status: status as Status | undefined, dateApplied: dateApplied as string | null | undefined }, [
          'legacy-applied',
          'legacy-status',
        ]),
  }
}
