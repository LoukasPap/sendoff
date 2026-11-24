import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { SQSEvent } from 'aws-lambda'
import type { ActivityStore } from '../src/activity.ts'
import { newEvent } from '../src/events.ts'
import { handleBatch } from '../src/handle-batch.ts'
import type { ApplicationEvent } from '../src/schemas.ts'

function fakeStore() {
  const recorded: ApplicationEvent[] = []
  const store: ActivityStore = {
    async record(event) {
      recorded.push(event)
      return 'recorded'
    },
  }
  return { store, recorded }
}

/** Only the fields the handler reads. */
const batch = (...bodies: string[]) =>
  ({ Records: bodies.map((body, i) => ({ messageId: `m${i}`, body })) }) as unknown as SQSEvent

describe('handleBatch', () => {
  test('records every message and reports no failures', async () => {
    const { store, recorded } = fakeStore()
    const first = newEvent('application.created', 'alice', 'app-1')
    const second = newEvent('application.deleted', 'alice', 'app-2')

    const result = await handleBatch(batch(JSON.stringify(first), JSON.stringify(second)), store)

    assert.equal(recorded.length, 2)
    assert.deepEqual(result, { batchItemFailures: [] })
  })

  test('reports only the messages that failed, and still handles the rest', async () => {
    const { store, recorded } = fakeStore()
    const good = newEvent('application.created', 'alice', 'app-1')

    const result = await handleBatch(batch('not json', JSON.stringify(good), '{"type":"nonsense"}'), store)

    assert.equal(recorded.length, 1)
    assert.deepEqual(result, { batchItemFailures: [{ itemIdentifier: 'm0' }, { itemIdentifier: 'm2' }] })
  })

  test('reports a message the store could not write', async () => {
    const store: ActivityStore = {
      async record() {
        throw new Error('database unavailable')
      },
    }
    const event = newEvent('application.created', 'alice', 'app-1')

    const result = await handleBatch(batch(JSON.stringify(event)), store)

    assert.deepEqual(result, { batchItemFailures: [{ itemIdentifier: 'm0' }] })
  })
})
