import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  applyLegacyStatus,
  dropRetired,
  historyFrom,
  MAX_STEPS,
  statusHistorySchema,
  summarize,
  withStatusHistory,
  type StatusStep,
} from '../src/status-history.ts'

const step = (status: string, date: string | null = null, id?: string) => ({ id, status, date })
const ok = (steps: unknown) => statusHistorySchema.safeParse(steps).success
const statuses = (steps: StatusStep[]) => steps.map((s) => s.status)

describe('statusHistorySchema', () => {
  test('accepts valid histories', () => {
    assert.ok(ok([step('Applied')]))
    assert.ok(ok([step('Applied', '2026-10-01'), step('Rejected')]))
    assert.ok(ok([step('Applied'), step('Interview'), step('Interview'), step('Offer'), step('Accepted')]))
    assert.ok(ok([step('Applied', '2026-10-05'), step('Interview', '2026-10-01')]), 'dates out of order are allowed')
    assert.ok(
      ok([step('Applied'), step('Offer'), step('Negotiation'), step('Offer'), step('Negotiation'), step('Accepted')]),
      'a revised offer after a negotiation',
    )
  })

  test('limits the steps after an Offer', () => {
    const bad = [
      [step('Applied'), step('Negotiation')],
      [step('Applied'), step('Interview'), step('Negotiation'), step('Offer')],
      [step('Applied'), step('Offer'), step('Interview')],
      [step('Applied'), step('Offer'), step('Negotiation'), step('Interview')],
      [step('Applied'), step('Offer'), step('Rejected')],
      [step('Applied'), step('Offer'), step('Offer')],
      [step('Applied'), step('Offer'), step('Negotiation'), step('Negotiation')],
    ]
    for (const steps of bad) assert.equal(ok(steps), false, JSON.stringify(steps))
  })

  test('rejects broken histories', () => {
    const bad = [
      [],
      [step('Interview')],
      [step('Applied'), step('Applied')],
      [step('Applied'), step('Rejected'), step('Interview')],
      [step('Applied'), step('Offer'), step('Accepted'), step('Negotiation')],
      [step('Applied'), step('Waiting')],
      [step('Applied'), step('Accepted')],
      [step('Applied'), step('Interview'), step('Accepted')],
      [step('Applied'), step('Hired')],
      [step('Applied', '2026-13-01')],
      [step('Applied', null, 'x'), step('Interview', null, 'x')],
      [step('Applied'), ...Array.from({ length: MAX_STEPS }, () => step('Interview'))],
    ]
    for (const steps of bad) assert.equal(ok(steps), false, JSON.stringify(steps))
  })

  test('gives each step an id, keeping the ones sent', () => {
    const [first, second] = statusHistorySchema.parse([step('Applied', null, 'mine'), step('Interview')])
    assert.equal(first.id, 'mine')
    assert.match(second.id, /^[0-9A-Z]{26}$/)
  })
})

describe('legacy status', () => {
  const history = statusHistorySchema.parse([step('Applied', '2026-10-01', 'a'), step('Interview', null, 'b')])

  test('historyFrom builds Applied plus the status', () => {
    assert.deepEqual(statuses(historyFrom({})), ['Applied'])
    assert.deepEqual(historyFrom({ status: 'Offer', dateApplied: '2026-10-01' }, ['x', 'y']), [
      { id: 'x', status: 'Applied', date: '2026-10-01' },
      { id: 'y', status: 'Offer', date: null },
    ])
  })

  test('applyLegacyStatus adds, keeps, replaces and resets', () => {
    assert.deepEqual(applyLegacyStatus(history, { status: 'Interview' }), history, 'same status is no change')
    assert.deepEqual(statuses(applyLegacyStatus(history, { status: 'Offer' })), ['Applied', 'Interview', 'Offer'])
    assert.deepEqual(statuses(applyLegacyStatus(history, { status: 'Applied' })), ['Applied'])
    const rejected = applyLegacyStatus(history, { status: 'Rejected' })
    assert.deepEqual(statuses(applyLegacyStatus(rejected, { status: 'Offer' })), ['Applied', 'Interview', 'Offer'])
    assert.equal(applyLegacyStatus(history, { dateApplied: '2026-09-30' })[0].date, '2026-09-30')
  })

  test('summarize reads the current status and the date applied', () => {
    assert.deepEqual(summarize(history), { status: 'Interview', dateApplied: '2026-10-01' })
  })

  test('withStatusHistory converts old rows with fixed ids and keeps new ones', () => {
    const old = withStatusHistory({ id: '1', status: 'Offer', dateApplied: '2026-10-01' })
    assert.deepEqual(old, {
      id: '1',
      statusHistory: [
        { id: 'legacy-applied', status: 'Applied', date: '2026-10-01' },
        { id: 'legacy-status', status: 'Offer', date: null },
      ],
    })
    assert.deepEqual(withStatusHistory({ id: '1', statusHistory: history }), { id: '1', statusHistory: history })
  })

  test('withStatusHistory leaves out retired Waiting steps', () => {
    const old = withStatusHistory({ id: '1', status: 'Waiting', dateApplied: '2026-10-01' })
    assert.deepEqual(old.statusHistory, [{ id: 'legacy-applied', status: 'Applied', date: '2026-10-01' }])
    const stored = [step('Applied', null, 'a'), step('Waiting', null, 'b'), step('Interview', null, 'c')]
    assert.deepEqual(statuses(withStatusHistory({ statusHistory: stored }).statusHistory), ['Applied', 'Interview'])
  })

  test('dropRetired keeps the later of two Offers left side by side', () => {
    const stored = [step('Applied', null, 'a'), step('Offer', '2026-10-02', 'b'), step('Waiting', null, 'c'), step('Offer', '2026-10-09', 'd')]
    assert.deepEqual(dropRetired(stored as StatusStep[]), [stored[0], stored[3]])
  })
})
