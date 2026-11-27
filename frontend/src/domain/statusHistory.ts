// Rules and helpers for an application's status history. The server enforces the same rules
// (backend/src/status-history.ts); the UI keeps the user from breaking them in the first place.
// See docs/status-history.md.

import { AFTER_OFFER, FINAL_STATUSES, MAX_STEPS, NO_REPEAT, STATUSES, type Application, type Status, type StatusStep } from './types'

const NEW_PREFIX = 'new-'
let counter = 0

/** A step made in the browser. Its temporary id is left out when it is sent, so the server makes one. */
export function newStep(status: Status, date: string | null = null): StatusStep {
  counter += 1
  return { id: `${NEW_PREFIX}${counter}`, status, date }
}

export const isNewStep = (step: StatusStep) => step.id.startsWith(NEW_PREFIX)

export const isFinal = (status: Status) => FINAL_STATUSES.includes(status)

/** The history as the API takes it: steps made in the browser go without an id. */
export function toWireHistory(steps: StatusStep[]): Array<Omit<StatusStep, 'id'> & { id?: string }> {
  return steps.map((step) => (isNewStep(step) ? { status: step.status, date: step.date } : { ...step }))
}

/** Gives steps made in the browser a permanent id, for the stores that stand in for the server. */
export function assignIds(steps: StatusStep[], makeId: () => string): StatusStep[] {
  return steps.map((step) => (isNewStep(step) ? { ...step, id: makeId() } : { ...step }))
}

/** The history a single status stands for, for records saved before histories existed. */
export function legacyHistory(status: Status = 'Applied', dateApplied: string | null = null): StatusStep[] {
  const applied: StatusStep = { id: 'legacy-applied', status: 'Applied', date: dateApplied }
  return dropRetired(status === 'Applied' ? [applied] : [applied, { id: 'legacy-status', status, date: null }])
}

/** Statuses that were dropped (Waiting). Saved steps with them are left out when read. */
const RETIRED_STATUSES: readonly string[] = ['Waiting']

/**
 * A saved history without retired steps. An Offer or Negotiation then left straight before
 * another of the same goes too: the later one is the one that stands. Same as the server's.
 */
export function dropRetired(steps: StatusStep[]): StatusStep[] {
  const kept = steps.filter((step) => !RETIRED_STATUSES.includes(step.status))
  return kept.filter((step, index) => !(NO_REPEAT.includes(step.status) && kept[index + 1]?.status === step.status))
}

/** Adds the fields read from the history: the current status and the date applied. */
export function withDerived<T extends { statusHistory: StatusStep[] }>(app: T): T & Pick<Application, 'status' | 'dateApplied'> {
  const steps = app.statusHistory
  return { ...app, status: steps[steps.length - 1].status, dateApplied: steps[0].date }
}

/** The history with the Applied step's date changed: what the "Date applied" field edits. */
export function withAppliedDate(steps: StatusStep[], date: string | null): StatusStep[] {
  return steps.map((step, index) => (index === 0 ? { ...step, date } : step))
}

export function sameHistory(a: StatusStep[], b: StatusStep[]): boolean {
  return a.length === b.length && a.every((step, index) => step.id === b[index].id && step.status === b[index].status && step.date === b[index].date)
}

/** One choice in a status picker; a disabled one says why. */
export interface StatusOption {
  status: Status
  disabledReason?: string
}

/** Every rule the history breaks, as the server would reject it. Empty when it is fine. */
export function historyProblems(steps: StatusStep[]): string[] {
  const problems: string[] = []
  if (steps.length === 0 || steps[0].status !== 'Applied') problems.push('The first step must be Applied.')
  if (steps.length > MAX_STEPS) problems.push(`A history has at most ${MAX_STEPS} steps.`)
  const last = steps.length - 1
  const firstOffer = steps.findIndex((step) => step.status === 'Offer')
  for (const [index, step] of steps.entries()) {
    const afterOffer = firstOffer >= 0 && index > firstOffer
    if (index > 0 && step.status === 'Applied') problems.push('Only the first step can be Applied.')
    if (isFinal(step.status) && index !== last) problems.push(`${step.status} must be the last step.`)
    if ((step.status === 'Accepted' || step.status === 'Negotiation') && !afterOffer)
      problems.push(`${step.status} needs an Offer before it.`)
    if (afterOffer && !AFTER_OFFER.includes(step.status)) problems.push(`${step.status} can’t come after an Offer.`)
    if (NO_REPEAT.includes(step.status) && steps[index - 1]?.status === step.status)
      problems.push(`${step.status} can’t follow another ${step.status}.`)
  }
  return problems
}

/** The first rule the history breaks, as the server would reject it, or null. */
export const historyProblem = (steps: StatusStep[]): string | null => historyProblems(steps)[0] ?? null

/**
 * The rule a change newly breaks, or null. Only new problems count, so a history saved under
 * older rules can still be fixed one step at a time.
 */
function newProblem(before: StatusStep[], after: StatusStep[]): string | null {
  const added = historyProblems(after)
  for (const known of historyProblems(before)) {
    const index = added.indexOf(known)
    if (index >= 0) added.splice(index, 1)
  }
  return added[0] ?? null
}

/**
 * The statuses a step at `position` may have: a new step inserted there (`replacing` false),
 * or the step already there (`replacing` true). Left out: Applied (only the first step), final
 * statuses away from the end, and anything but AFTER_OFFER once an Offer comes before. The
 * rest are disabled, with the reason, when they would break a rule.
 */
export function statusOptions(steps: StatusStep[], position: number, replacing: boolean): StatusOption[] {
  const atEnd = replacing ? position === steps.length - 1 : position === steps.length
  const offerBefore = steps.slice(0, position).some((step) => step.status === 'Offer')
  return STATUSES.filter(
    (status) => status !== 'Applied' && (atEnd || !isFinal(status)) && (!offerBefore || AFTER_OFFER.includes(status)),
  ).map((status) => {
    const candidate: StatusStep = { id: 'candidate', status, date: null }
    const next = replacing
      ? steps.map((step, index) => (index === position ? { ...step, status } : step))
      : [...steps.slice(0, position), candidate, ...steps.slice(position)]
    const reason = newProblem(steps, next)
    return reason ? { status, disabledReason: reason } : { status }
  })
}

/**
 * The statuses a new application can start with. It starts as Applied plus, at most, one more
 * step, so the same rules apply as for a step added after Applied: no Offer yet to accept or negotiate.
 */
export const NEW_APPLICATION_OPTIONS: StatusOption[] = [{ status: 'Applied' }, ...statusOptions([newStep('Applied')], 1, false)]

/** Why a step can't be deleted, or null when it can. */
export function deleteBlockedReason(steps: StatusStep[], index: number): string | null {
  if (index === 0) return 'The Applied step is always kept.'
  return newProblem(
    steps,
    steps.filter((_, i) => i !== index),
  )
}

/** Why no step can be added after `index`, or null when one can. Null too for a final step, which shows no button at all. */
export function insertBlockedReason(steps: StatusStep[]): string | null {
  return steps.length >= MAX_STEPS ? `A history has at most ${MAX_STEPS} steps.` : null
}

/** A step can follow `index` unless that step ends the history. */
export const canInsertAfter = (steps: StatusStep[], index: number) => !isFinal(steps[index].status)

/** Statuses that last a while rather than happen on a day: their steps show no date. */
export const UNDATED_STATUSES: readonly Status[] = ['Negotiation']

export const hasDate = (status: Status) => !UNDATED_STATUSES.includes(status)

/** The date the UI shows for a step: none for Negotiation, even if one was saved. */
export const stepDate = (step: StatusStep) => (hasDate(step.status) ? step.date : null)

/** True when the step is dated earlier than the closest dated step before it. It still saves. */
export function isOutOfOrder(steps: StatusStep[], index: number): boolean {
  const date = stepDate(steps[index])
  if (!date) return false
  for (let earlier = index - 1; earlier >= 0; earlier -= 1) {
    const previous = stepDate(steps[earlier])
    if (previous) return date < previous
  }
  return false
}

const DAY_MS = 24 * 60 * 60 * 1000
const toDay = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)))

/**
 * The time between a step and the next one, as shown under the connector between them:
 * "Same day", "1 day", "12 days". Null when either has no date or they are out of order.
 */
export function gapLabel(from: StatusStep, to: StatusStep): string | null {
  const start = stepDate(from)
  const end = stepDate(to)
  if (!start || !end) return null
  const days = daysBetween(start, end)
  if (days < 0) return null
  return days === 0 ? 'Same day' : dayCount(days)
}

/**
 * The days from the last step to `today`, as shown before the button that adds a step.
 * Null when the last step has no date or isn't before today.
 */
export function sinceLabel(last: StatusStep, today: string): string | null {
  const start = stepDate(last)
  if (!start) return null
  const days = daysBetween(start, today)
  return days > 0 ? dayCount(days) : null
}

const daysBetween = (start: string, end: string) => Math.round((toDay(end) - toDay(start)) / DAY_MS)
const dayCount = (days: number) => `${days} ${days === 1 ? 'day' : 'days'}`

/** The caption under a step's date. */
export const DATE_CAPTIONS: Record<Status, string> = {
  Applied: 'Date applied',
  Interview: 'Date of the interview',
  Offer: 'Date of the offer',
  Negotiation: 'Negotiating since',
  Rejected: 'Date of the rejection',
  Accepted: 'Date accepted',
}

/**
 * The days since the status last moved: from the latest step date to `today`. Null when the
 * application has ended (Accepted or Rejected) or no step has a date.
 */
export function daysWithoutUpdate(steps: StatusStep[], today: string): number | null {
  if (steps.length === 0 || isFinal(steps[steps.length - 1].status)) return null
  const dates = steps.map(stepDate).filter((date): date is string => date !== null)
  if (dates.length === 0) return null
  const latest = dates.reduce((a, b) => (a > b ? a : b))
  return Math.max(0, daysBetween(latest, today))
}

/** The days without an update, when they reach `staleDays`; otherwise null (no warning). */
export function staleFor(steps: StatusStep[], staleDays: number, today: string): number | null {
  const days = daysWithoutUpdate(steps, today)
  return days !== null && days >= staleDays ? days : null
}
