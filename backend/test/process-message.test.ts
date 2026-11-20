import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { ActivityStore } from '../src/activity.ts'
import { newEvent } from '../src/events.ts'
import { InvalidMessageError, processMessage } from '../src/process-message.ts'
import type { ApplicationEvent } from '../src/schemas.ts'

/** A store that remembers what it was asked to record, so no database is needed. */
function fakeStore(result: 'recorded' | 'duplicate' = 'recorded') {
  const recorded: ApplicationEvent[] = []
  const store: ActivityStore = {
    async record(event) {
      recorded.push(event)
      return result
    },
  }
  return { store, recorded }
}

describe('processMessage', () => {
  test('records a valid event', async () => {
    const { store, recorded } = fakeStore()
    const event = newEvent('application.created', 'alice', 'app-1', { role: 'Engineer' })

    await processMessage(JSON.stringify(event), store)

    assert.deepEqual(recorded, [event])
  })

  test('accepts an event without data', async () => {
    const { store, recorded } = fakeStore()
    const event = JSON.parse(JSON.stringify(newEvent('application.deleted', 'alice', 'app-1')))

    await processMessage(JSON.stringify(event), store)

    assert.equal(recorded.length, 1)
  })

  test('treats a duplicate as success', async () => {
    const { store } = fakeStore('duplicate')
    const event = newEvent('application.updated', 'alice', 'app-1', { status: 'Interview' })

    await assert.doesNotReject(processMessage(JSON.stringify(event), store))
  })

  test('rejects a body that is not JSON', async () => {
    const { store, recorded } = fakeStore()

    await assert.rejects(processMessage('poison', store), InvalidMessageError)
    assert.equal(recorded.length, 0)
  })

  test('rejects a missing or empty body', async () => {
    const { store, recorded } = fakeStore()

    await assert.rejects(processMessage(undefined, store), InvalidMessageError)
    await assert.rejects(processMessage('', store), InvalidMessageError)
    assert.equal(recorded.length, 0)
  })

  test('rejects JSON that is not a valid event', async () => {
    const { store, recorded } = fakeStore()
    const valid = newEvent('application.created', 'alice', 'app-1')

    const bodies = [
      '{"hello":"world"}',
      '[]',
      'null',
      JSON.stringify({ ...valid, type: 'application.exploded' }),
      JSON.stringify({ ...valid, eventId: '' }),
      JSON.stringify({ ...valid, occurredAt: 'yesterday' }),
      JSON.stringify({ ...valid, userId: undefined }),
    ]
    for (const body of bodies) {
      await assert.rejects(processMessage(body, store), InvalidMessageError, body)
    }
    assert.equal(recorded.length, 0)
  })

  test('lets a store failure through unchanged, so the message is retried', async () => {
    const failure = new Error('DynamoDB is down')
    const store: ActivityStore = {
      async record() {
        throw failure
      },
    }
    const event = newEvent('application.created', 'alice', 'app-1')

    await assert.rejects(processMessage(JSON.stringify(event), store), (err) => {
      assert.equal(err, failure)
      assert.ok(!(err instanceof InvalidMessageError))
      return true
    })
  })
})
