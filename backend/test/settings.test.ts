import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import type { AddressInfo } from 'node:net'
import { CreateTableCommand, DeleteTableCommand } from '@aws-sdk/client-dynamodb'
import { buildApp } from '../src/build-app.ts'
import { loadConfig } from '../src/config.ts'
import { createApplicationRepository, createDocumentClient } from '../src/repository.ts'
import { createSettingsRepository } from '../src/settings.ts'

// Needs a DynamoDB endpoint, e.g. DYNAMODB_ENDPOINT=http://localhost:4566 npm test
const endpoint = process.env.DYNAMODB_ENDPOINT
const tableName = `user-settings-test-${Date.now()}`

describe('settings API', { skip: !endpoint && 'set DYNAMODB_ENDPOINT to run' }, () => {
  const config = loadConfig({ AUTH_MODE: 'dev', NODE_ENV: 'test', DYNAMODB_ENDPOINT: endpoint })
  const client = createDocumentClient(config)
  let server: ReturnType<ReturnType<typeof buildApp>['listen']>
  let base = ''

  before(async () => {
    await client.send(
      new CreateTableCommand({
        TableName: tableName,
        BillingMode: 'PAY_PER_REQUEST',
        KeySchema: [{ AttributeName: 'userId', KeyType: 'HASH' }],
        AttributeDefinitions: [{ AttributeName: 'userId', AttributeType: 'S' }],
      }),
    )
    // The applications table is never touched here.
    const applications = createApplicationRepository(client, 'unused-applications')
    server = buildApp(config, applications, createSettingsRepository(client, tableName)).listen(0)
    base = `http://localhost:${(server.address() as AddressInfo).port}`
  })

  after(async () => {
    server?.close()
    await client.send(new DeleteTableCommand({ TableName: tableName }))
    client.destroy()
  })

  const call = (user: string | null, method: string, body?: unknown) =>
    fetch(`${base}/settings`, {
      method,
      headers: { 'content-type': 'application/json', ...(user && { 'x-dev-user-id': user }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  test('a user who saved nothing gets the defaults', async () => {
    const reply = await call('alice', 'GET')
    assert.equal(reply.status, 200)
    assert.deepEqual(await reply.json(), { hidden: [], staleDays: 14 })
  })

  test('saves the settings and reads them back, per user', async () => {
    const settings = { hidden: ['notes', 'foundAt'], staleDays: 30 }
    const saved = await call('bob', 'PUT', { ...settings, userId: 'mallory' })
    assert.equal(saved.status, 200)
    assert.deepEqual(await saved.json(), settings)
    assert.deepEqual(await (await call('bob', 'GET')).json(), settings)

    const changed = { hidden: [], staleDays: 7 }
    await call('bob', 'PUT', changed)
    assert.deepEqual(await (await call('bob', 'GET')).json(), changed, 'a save replaces the old settings')
    assert.deepEqual(await (await call('mallory', 'GET')).json(), { hidden: [], staleDays: 14 })
  })

  test('rejects invalid settings with 400 and keeps the saved ones', async () => {
    const good = { hidden: ['dateApplied'], staleDays: 21 }
    await call('carol', 'PUT', good)
    const bad: unknown[] = [
      {},
      { hidden: [] },
      { staleDays: 14 },
      { hidden: ['salary'], staleDays: 14 },
      { hidden: ['notes', 'notes'], staleDays: 14 },
      { hidden: 'notes', staleDays: 14 },
      { hidden: [], staleDays: 0 },
      { hidden: [], staleDays: 366 },
      { hidden: [], staleDays: 1.5 },
      { hidden: [], staleDays: '14' },
      [],
    ]
    for (const body of bad) {
      assert.equal((await call('carol', 'PUT', body)).status, 400, JSON.stringify(body))
    }
    assert.deepEqual(await (await call('carol', 'GET')).json(), good)
  })

  test('needs a signed-in user', async () => {
    assert.equal((await call(null, 'GET')).status, 401)
    assert.equal((await call(null, 'PUT', { hidden: [], staleDays: 14 })).status, 401)
  })

  test('the browser may send PUT from the allowed origin', async () => {
    const preflight = await fetch(`${base}/settings`, {
      method: 'OPTIONS',
      headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'PUT' },
    })
    assert.equal(preflight.status, 204)
    assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /PUT/)
  })
})
