import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { marshall } from '@aws-sdk/util-dynamodb'
import { toApplicationEvent, type StreamRecord } from '../src/events.ts'

const applied = { id: 'step-1', status: 'Applied', date: '2026-10-28' }

const stored = {
  userId: 'alice',
  id: '01JD0000000000000000000000',
  role: 'Engineer',
  company: 'Acme',
  salary: 62000,
  foundAt: 'LinkedIn',
  notes: '',
  statusHistory: [applied],
  archived: false,
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
}

/** A row saved before status histories. */
const legacy = {
  ...stored,
  statusHistory: undefined,
  status: 'Interview',
  dateApplied: '2026-10-28',
}

/** A stream record the way Lambda delivers it, with both images. */
function record(eventName: string, oldItem?: object, newItem?: object): StreamRecord {
  return {
    eventID: 'abc123',
    eventName,
    dynamodb: {
      ApproximateCreationDateTime: 1_764_000_000,
      SequenceNumber: '100',
      ...(oldItem && { OldImage: marshall(oldItem, { removeUndefinedValues: true }) }),
      ...(newItem && { NewImage: marshall(newItem, { removeUndefinedValues: true }) }),
    },
  }
}

describe('toApplicationEvent', () => {
  test('INSERT is application.created with the fields the user typed', () => {
    const event = toApplicationEvent(record('INSERT', undefined, stored))
    assert.deepEqual(event, {
      eventId: '2026-11-01T10:00:00.000Z#abc123',
      type: 'application.created',
      occurredAt: '2026-11-01T10:00:00.000Z',
      userId: 'alice',
      applicationId: stored.id,
      data: {
        role: 'Engineer',
        company: 'Acme',
        salary: 62000,
        salaryMax: null,
        foundAt: 'LinkedIn',
        notes: '',
        statusHistory: [applied],
        status: 'Applied',
        dateApplied: '2026-10-28',
      },
    })
  })

  test('a salary range is sent with both ends', () => {
    const event = toApplicationEvent(record('INSERT', undefined, { ...stored, salaryMax: 80000 }))
    assert.equal(event?.data?.salary, 62000)
    assert.equal(event?.data?.salaryMax, 80000)
  })

  test('adding a maximum sends only the maximum', () => {
    const after = { ...stored, salaryMax: 80000, updatedAt: '2026-11-02T09:00:00.000Z' }
    const event = toApplicationEvent(record('MODIFY', stored, after))
    assert.deepEqual(event?.data, { salaryMax: 80000 })
  })

  test('a row saved before ranges reads as a single value, so changing something else sends no salaryMax', () => {
    const after = { ...stored, salaryMax: null, role: 'Staff Engineer', updatedAt: '2026-11-02T09:00:00.000Z' }
    const event = toApplicationEvent(record('MODIFY', stored, after))
    assert.deepEqual(event?.data, { role: 'Staff Engineer' })
  })

  test('MODIFY is application.updated with only what changed', () => {
    const after = { ...stored, salary: null, updatedAt: '2026-11-02T09:00:00.000Z' }
    const event = toApplicationEvent(record('MODIFY', stored, after))
    assert.equal(event?.type, 'application.updated')
    assert.equal(event?.occurredAt, '2026-11-02T09:00:00.000Z')
    assert.deepEqual(event?.data, { salary: null })
  })

  test('a new step sends the history and the new status', () => {
    const interview = { id: 'step-2', status: 'Interview', date: '2026-11-05' }
    const after = { ...stored, statusHistory: [applied, interview], updatedAt: '2026-11-02T09:00:00.000Z' }
    const event = toApplicationEvent(record('MODIFY', stored, after))
    assert.deepEqual(event?.data, { statusHistory: [applied, interview], status: 'Interview' })
  })

  test('changing the Applied date sends the history and the date applied', () => {
    const after = { ...stored, statusHistory: [{ ...applied, date: '2026-10-29' }] }
    assert.deepEqual(toApplicationEvent(record('MODIFY', stored, after))?.data, {
      statusHistory: [{ ...applied, date: '2026-10-29' }],
      dateApplied: '2026-10-29',
    })
  })

  test('a row saved before histories reads as one', () => {
    const created = toApplicationEvent(record('INSERT', undefined, legacy))
    assert.equal(created?.data?.status, 'Interview')
    assert.deepEqual(created?.data?.statusHistory, [
      { id: 'legacy-applied', status: 'Applied', date: '2026-10-28' },
      { id: 'legacy-status', status: 'Interview', date: null },
    ])
    // Editing another field of that row leaves its history alone.
    const edited = { ...legacy, notes: 'Called back', updatedAt: '2026-11-02T09:00:00.000Z' }
    assert.deepEqual(toApplicationEvent(record('MODIFY', legacy, edited))?.data, { notes: 'Called back' })
  })

  test('archiving is application.archived; unarchiving is an update', () => {
    const archived = { ...stored, archived: true, updatedAt: '2026-11-03T00:00:00.000Z' }
    assert.equal(toApplicationEvent(record('MODIFY', stored, archived))?.type, 'application.archived')
    const restored = { ...archived, archived: false }
    const event = toApplicationEvent(record('MODIFY', archived, restored))
    assert.equal(event?.type, 'application.updated')
    assert.deepEqual(event?.data, { archived: false })
  })

  test('a write that only touched updatedAt is no event', () => {
    const touched = { ...stored, updatedAt: '2026-11-04T00:00:00.000Z' }
    assert.equal(toApplicationEvent(record('MODIFY', stored, touched)), null)
  })

  test('REMOVE is application.deleted at the stream record time', () => {
    const event = toApplicationEvent(record('REMOVE', stored))
    assert.equal(event?.type, 'application.deleted')
    assert.equal(event?.occurredAt, new Date(1_764_000_000 * 1000).toISOString())
    assert.equal(event?.data, undefined)
  })

  test('the same record always gives the same event id', () => {
    const first = toApplicationEvent(record('REMOVE', stored))
    const again = toApplicationEvent(record('REMOVE', stored))
    assert.equal(first?.eventId, again?.eventId)
  })

  test('accepts the SDK shape, where the time is a Date', () => {
    const sdk = record('REMOVE', stored)
    sdk.dynamodb!.ApproximateCreationDateTime = new Date('2026-11-05T00:00:00.000Z')
    assert.equal(toApplicationEvent(sdk)?.occurredAt, '2026-11-05T00:00:00.000Z')
  })

  test('a record without the images it needs throws', () => {
    assert.throws(() => toApplicationEvent(record('MODIFY', undefined, stored)), /missing images/)
  })
})
