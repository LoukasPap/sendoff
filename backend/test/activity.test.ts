import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import {
  CreateTableCommand,
  DeleteTableCommand,
} from '@aws-sdk/client-dynamodb'
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { createActivityStore } from '../src/activity.ts'
import { loadConfig } from '../src/config.ts'
import { newEvent } from '../src/events.ts'
import { createDocumentClient } from '../src/repository.ts'

// Needs a DynamoDB endpoint, e.g. DYNAMODB_ENDPOINT=http://localhost:4566 npm test
const endpoint = process.env.DYNAMODB_ENDPOINT
const tableName = `activity-test-${Date.now()}`

describe(
  'activity store',
  { skip: !endpoint && 'set DYNAMODB_ENDPOINT to run' },
  () => {
    const config = loadConfig({
      AUTH_MODE: 'dev',
      NODE_ENV: 'test',
      DYNAMODB_ENDPOINT: endpoint,
    })
    const client = createDocumentClient(config)
    const store = createActivityStore(client, tableName)

    before(async () => {
      await client.send(
        new CreateTableCommand({
          TableName: tableName,
          BillingMode: 'PAY_PER_REQUEST',
          KeySchema: [
            { AttributeName: 'userId', KeyType: 'HASH' },
            { AttributeName: 'eventId', KeyType: 'RANGE' },
          ],
          AttributeDefinitions: [
            { AttributeName: 'userId', AttributeType: 'S' },
            { AttributeName: 'eventId', AttributeType: 'S' },
          ],
        }),
      )
    })

    after(async () => {
      await client.send(new DeleteTableCommand({ TableName: tableName }))
      client.destroy()
    })

    const rowsFor = async (userId: string) => {
      const result = await client.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'userId = :userId',
          ExpressionAttributeValues: { ':userId': userId },
        }),
      )
      return result.Items ?? []
    }

    test('records an event as a row', async () => {
      const event = newEvent('application.created', 'alice', 'app-1', {
        role: 'Frontend Engineer',
      })

      assert.equal(await store.record(event), 'recorded')

      const { Item } = await client.send(
        new GetCommand({
          TableName: tableName,
          Key: { userId: 'alice', eventId: event.eventId },
        }),
      )
      assert.equal(Item?.type, 'application.created')
      assert.equal(Item?.applicationId, 'app-1')
      assert.deepEqual(Item?.data, { role: 'Frontend Engineer' })
    })

    test('recording the same event twice is a duplicate and writes one row', async () => {
      const event = newEvent('application.updated', 'bob', 'app-2', {
        status: 'Interview',
      })

      assert.equal(await store.record(event), 'recorded')
      assert.equal(await store.record(event), 'duplicate')

      assert.equal((await rowsFor('bob')).length, 1)
    })

    test('different events for the same user are all recorded', async () => {
      const first = newEvent('application.created', 'carol', 'app-3', {
        role: 'Backend Engineer',
      })
      const second = newEvent('application.archived', 'carol', 'app-3', {
        archived: true,
      })

      assert.equal(await store.record(first), 'recorded')
      assert.equal(await store.record(second), 'recorded')

      const rows = await rowsFor('carol')
      assert.equal(rows.length, 2)
      // ULIDs sort by creation time, so the sort key keeps the history in order.
      assert.deepEqual(
        rows.map((row) => row.type),
        ['application.created', 'application.archived'],
      )
    })

    test("one user's events never appear under another user", async () => {
      const event = newEvent('application.deleted', 'dave', 'app-4')
      const withoutData = JSON.parse(JSON.stringify(event))

      assert.equal(await store.record(withoutData), 'recorded')

      assert.equal((await rowsFor('dave')).length, 1)
      assert.equal((await rowsFor('erin')).length, 0)
    })
  },
)
