import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { marshall } from '@aws-sdk/util-dynamodb'
import { toApplicationEvent, type StreamRecord } from '../src/events.ts'

const stored = {
  userId: 'alice',
  id: '01JD0000000000000000000000',
  role: 'Engineer',
  company: 'Acme',
  salary: 62000,
  status: 'Applied',
  foundAt: 'LinkedIn',
  notes: '',
  dateApplied: '2026-10-28',
  archived: false,
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
}

/** A stream record the way Lambda delivers it, with both images. */
function record(eventName: string, oldItem?: object, newItem?: object): StreamRecord {
  return {
    eventID: 'abc123',
    eventName,
    dynamodb: {
      ApproximateCreationDateTime: 1_764_000_000,
      SequenceNumber: '100',
      ...(oldItem && { OldImage: marshall(oldItem) }),
      ...(newItem && { NewImage: marshall(newItem) }),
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
        status: 'Applied',
        foundAt: 'LinkedIn',
        notes: '',
        dateApplied: '2026-10-28',
      },
    })
  })

  test('MODIFY is application.updated with only what changed', () => {
    const after = { ...stored, status: 'Interview', salary: null, updatedAt: '2026-11-02T09:00:00.000Z' }
    const event = toApplicationEvent(record('MODIFY', stored, after))
    assert.equal(event?.type, 'application.updated')
    assert.equal(event?.occurredAt, '2026-11-02T09:00:00.000Z')
    assert.deepEqual(event?.data, { status: 'Interview', salary: null })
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
