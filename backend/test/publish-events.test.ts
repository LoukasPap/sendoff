import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { PutEventsRequestEntry } from '@aws-sdk/client-eventbridge'
import { marshall } from '@aws-sdk/util-dynamodb'
import type { StreamRecord } from '../src/events.ts'
import { publishRecords, type SendEntries } from '../src/publish-events.ts'

const item = (n: number) => ({
  userId: 'alice',
  id: `01JD00000000000000000000${String(n).padStart(2, '0')}`,
  role: 'Engineer',
  company: `Company ${n}`,
  salary: null,
  statusHistory: [{ id: 'step-1', status: 'Applied', date: null }],
  foundAt: '',
  notes: '',
  archived: false,
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
})

/** INSERT records with sequence numbers 1..count. */
const inserts = (count: number): StreamRecord[] =>
  Array.from({ length: count }, (_, i) => ({
    eventID: `e${i + 1}`,
    eventName: 'INSERT',
    dynamodb: { SequenceNumber: String(i + 1), NewImage: marshall(item(i + 1)) },
  }))

/** Remembers every call; `failAt` makes the entry with that event id fail. */
function fakeBus(options: { failAt?: string; throws?: boolean } = {}) {
  const calls: PutEventsRequestEntry[][] = []
  const send: SendEntries = async (entries) => {
    calls.push(entries)
    if (options.throws) throw new Error('network down')
    return entries.map((entry) => {
      const { eventId } = JSON.parse(entry.Detail!)
      return eventId.endsWith(`#${options.failAt}`) ? { ErrorCode: 'InternalFailure' } : { EventId: `bus-${eventId}` }
    })
  }
  return { send, calls }
}

describe('publishRecords', () => {
  test('publishes every event to the bus with source and detail type', async () => {
    const { send, calls } = fakeBus()
    const result = await publishRecords(inserts(2), send, 'sendoff')

    assert.deepEqual(result, { batchItemFailures: [] })
    assert.equal(calls.length, 1)
    const [entry] = calls[0]
    assert.equal(entry.EventBusName, 'sendoff')
    assert.equal(entry.Source, 'sendoff.applications')
    assert.equal(entry.DetailType, 'application.created')
    assert.equal(JSON.parse(entry.Detail!).data.company, 'Company 1')
  })

  test('sends at most 10 entries per call, in order', async () => {
    const { send, calls } = fakeBus()
    await publishRecords(inserts(23), send, 'sendoff')
    assert.deepEqual(
      calls.map((entries) => entries.length),
      [10, 10, 3],
    )
    assert.equal(JSON.parse(calls[2][0].Detail!).data.company, 'Company 21')
  })

  test('stops at the first failed entry and reports its record', async () => {
    const { send, calls } = fakeBus({ failAt: 'e14' })
    const result = await publishRecords(inserts(23), send, 'sendoff')
    assert.deepEqual(result, { batchItemFailures: [{ itemIdentifier: '14' }] })
    assert.equal(calls.length, 2, 'nothing after the failure is sent')
  })

  test('a failed call reports the first record of that call', async () => {
    const { send } = fakeBus({ throws: true })
    const result = await publishRecords(inserts(3), send, 'sendoff')
    assert.deepEqual(result, { batchItemFailures: [{ itemIdentifier: '1' }] })
  })

  test('a record that cannot be read is reported after the ones before it are sent', async () => {
    const { send, calls } = fakeBus()
    const records = [...inserts(2), { eventID: 'bad', eventName: 'MODIFY', dynamodb: { SequenceNumber: '3' } }]
    const result = await publishRecords(records, send, 'sendoff')
    assert.deepEqual(result, { batchItemFailures: [{ itemIdentifier: '3' }] })
    assert.equal(calls[0].length, 2)
  })

  test('records that are no event are skipped', async () => {
    const { send, calls } = fakeBus()
    const touched: StreamRecord = {
      eventID: 't',
      eventName: 'MODIFY',
      dynamodb: {
        SequenceNumber: '1',
        OldImage: marshall(item(1)),
        NewImage: marshall({ ...item(1), updatedAt: '2026-11-02T00:00:00.000Z' }),
      },
    }
    assert.deepEqual(await publishRecords([touched], send, 'sendoff'), { batchItemFailures: [] })
    assert.equal(calls.length, 0)
  })
})
