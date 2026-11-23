import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import type { AddressInfo } from 'node:net'
import { CreateTableCommand, DeleteTableCommand } from '@aws-sdk/client-dynamodb'
import { buildApp } from '../src/build-app.ts'
import { loadConfig } from '../src/config.ts'
import { decodeTime, monotonicFactory } from 'ulid'
import { createApplicationRepository, createDocumentClient } from '../src/repository.ts'
import type { EventPublisher } from '../src/events.ts'
import type { ApplicationEvent } from '../src/schemas.ts'

// Needs a DynamoDB endpoint, e.g. DYNAMODB_ENDPOINT=http://localhost:8765 npm test
const endpoint = process.env.DYNAMODB_ENDPOINT
const tableName = `applications-test-${Date.now()}`

const valid = {
  role: 'Frontend Engineer',
  company: 'Acme',
  salary: 62000,
  status: 'Applied',
  foundAt: 'LinkedIn',
  notes: 'Phone screen on Friday',
  dateApplied: '2026-10-28',
}

// Remembers what the API announces, so the tests can check it.
const published: ApplicationEvent[] = []
const recordingPublisher: EventPublisher = {
  async publish(event) {
    published.push(event)
  },
}

const newId = monotonicFactory()

describe('applications API', { skip: !endpoint && 'set DYNAMODB_ENDPOINT to run' }, () => {
  const config = loadConfig({
    AUTH_MODE: 'dev',
    NODE_ENV: 'test',
    TABLE_NAME: tableName,
    DYNAMODB_ENDPOINT: endpoint,
  })
  const client = createDocumentClient(config)
  let server: ReturnType<ReturnType<typeof buildApp>['listen']>
  let base = ''

  before(async () => {
    await client.send(
      new CreateTableCommand({
        TableName: tableName,
        BillingMode: 'PAY_PER_REQUEST',
        KeySchema: [
          { AttributeName: 'userId', KeyType: 'HASH' },
          { AttributeName: 'id', KeyType: 'RANGE' },
        ],
        AttributeDefinitions: [
          { AttributeName: 'userId', AttributeType: 'S' },
          { AttributeName: 'id', AttributeType: 'S' },
        ],
      }),
    )
    server = buildApp(config, createApplicationRepository(client, tableName), recordingPublisher).listen(0)
    base = `http://localhost:${(server.address() as AddressInfo).port}`
  })

  after(async () => {
    server?.close()
    await client.send(new DeleteTableCommand({ TableName: tableName }))
    client.destroy()
  })

  // Node types `json()` as unknown; the tests assert on the shape themselves.
  type Reply = Omit<Response, 'json'> & { json(): Promise<any> }
  const call = (user: string | null, method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(user && { 'x-dev-user-id': user }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }) as Promise<Reply>

  test('health needs no auth; applications do', async () => {
    assert.equal((await call(null, 'GET', '/health')).status, 200)
    assert.equal((await call(null, 'GET', '/applications')).status, 401)
  })

  test('create, list, patch, archive and delete', async () => {
    const created = await call('alice', 'POST', '/applications', {
      ...valid,
      userId: 'mallory',
      archived: true,
    })
    assert.equal(created.status, 201)
    const app = await created.json()
    assert.match(app.id, /^[0-9A-HJKMNP-TV-Z]{26}$/)
    assert.equal(app.archived, false, 'client cannot set archived on create')
    assert.equal('userId' in app, false, 'owner is not exposed')

    const list = await (await call('alice', 'GET', '/applications')).json()
    assert.deepEqual(
      list.map((a: { id: string }) => a.id),
      [app.id],
    )

    const patched = await call('alice', 'PATCH', `/applications/${app.id}`, {
      status: 'Interview',
      salary: null,
    })
    assert.equal(patched.status, 200)
    const after = await patched.json()
    assert.equal(after.status, 'Interview')
    assert.equal(after.salary, null)
    assert.equal(after.company, 'Acme', 'other fields are untouched')

    await call('alice', 'PATCH', `/applications/${app.id}`, {
      archived: true,
    })
    assert.deepEqual(await (await call('alice', 'GET', '/applications')).json(), [])

    assert.equal((await call('alice', 'DELETE', `/applications/${app.id}`)).status, 204)
    assert.equal((await call('alice', 'DELETE', `/applications/${app.id}`)).status, 404)
  })

  test("a user cannot see, change or delete another user's application", async () => {
    const { id } = await (await call('alice', 'POST', '/applications', valid)).json()

    assert.deepEqual(await (await call('bob', 'GET', '/applications')).json(), [])
    assert.equal((await call('bob', 'PATCH', `/applications/${id}`, { status: 'Offer' })).status, 404)
    assert.equal((await call('bob', 'DELETE', `/applications/${id}`)).status, 404)

    const [still] = await (await call('alice', 'GET', '/applications')).json()
    assert.equal(still.id, id)
    assert.equal(still.status, 'Applied')
  })

  test('rejects invalid input with 400', async () => {
    const bad = [
      { ...valid, role: '   ' },
      { ...valid, status: 'Hired' },
      { ...valid, salary: -1 },
      { ...valid, dateApplied: '2026-13-40' },
      { ...valid, salary: '62000' },
    ]
    for (const body of bad) {
      assert.equal((await call('alice', 'POST', '/applications', body)).status, 400, JSON.stringify(body))
    }
    assert.equal((await call('alice', 'PATCH', '/applications/01JC8K3M2XQ7H4N9V5T6R0ABCD', {})).status, 400)
    assert.equal(
      (
        await call('alice', 'PATCH', '/applications/not-an-id', {
          status: 'Offer',
        })
      ).status,
      400,
    )
  })

  describe('import', () => {
    const made = (overrides = {}) => ({ id: newId(), ...valid, archived: false, ...overrides })

    test('keeps the ids it is given and sets the timestamps from them', async () => {
      const items = [made({ company: 'First' }), made({ company: 'Second', archived: true })]
      const reply = await call('carol', 'POST', '/applications/import', items)
      assert.equal(reply.status, 200)
      assert.deepEqual(await reply.json(), { imported: 2, skipped: 0 })

      // Archived ones are stored too, but the list never shows them.
      const list = await (await call('carol', 'GET', '/applications')).json()
      assert.deepEqual(
        list.map((a: { id: string }) => a.id),
        [items[0].id],
      )
      assert.equal(list[0].company, 'First')
      assert.equal(list[0].createdAt, new Date(decodeTime(items[0].id)).toISOString())
      assert.equal('userId' in list[0], false)
    })

    test('importing the same set twice adds nothing and overwrites nothing', async () => {
      const item = made({ status: 'Applied' })
      await call('dave', 'POST', '/applications/import', [item])
      await call('dave', 'PATCH', `/applications/${item.id}`, { status: 'Offer' })

      const again = await call('dave', 'POST', '/applications/import', [item, made()])
      assert.deepEqual(await again.json(), { imported: 1, skipped: 1 })

      const list = await (await call('dave', 'GET', '/applications')).json()
      assert.equal(list.length, 2)
      const kept = list.find((a: { id: string }) => a.id === item.id)
      assert.equal(kept.status, 'Offer', 'the edit made after the first import survives')
    })

    test('two users can import the same id independently', async () => {
      const item = made()
      assert.deepEqual(await (await call('erin', 'POST', '/applications/import', [item])).json(), {
        imported: 1,
        skipped: 0,
      })
      assert.deepEqual(await (await call('frank', 'POST', '/applications/import', [item])).json(), {
        imported: 1,
        skipped: 0,
      })
    })

    test('announces only what was added', async () => {
      const item = made()
      await call('gina', 'POST', '/applications/import', [item])
      const fresh = made()
      published.length = 0
      await call('gina', 'POST', '/applications/import', [item, fresh])

      assert.equal(published.length, 1)
      assert.equal(published[0].type, 'application.created')
      assert.equal(published[0].applicationId, fresh.id)
      assert.equal(published[0].userId, 'gina')
      assert.equal(published[0].data?.company, 'Acme')
      assert.equal(published[0].data && 'id' in published[0].data, false)
    })

    test('an empty list is fine', async () => {
      const reply = await call('hank', 'POST', '/applications/import', [])
      assert.deepEqual(await reply.json(), { imported: 0, skipped: 0 })
    })

    test('rejects bad input with 400 and stores nothing', async () => {
      const good = made()
      const bad: unknown[] = [
        { not: 'an array' },
        [good, made({ id: 'not-an-id' })],
        [good, made({ id: 'Z'.repeat(26) })], // first character too high for a ULID
        [good, made({ id: undefined })],
        [good, made({ role: '   ' })],
        [good, made({ salary: -1 })],
        [good, made({ archived: 'no' })],
        Array.from({ length: 101 }, () => made()),
      ]
      for (const body of bad) {
        assert.equal(
          (await call('ivy', 'POST', '/applications/import', body)).status,
          400,
          JSON.stringify(body).slice(0, 80),
        )
      }
      assert.deepEqual(await (await call('ivy', 'GET', '/applications')).json(), [])
    })

    test('needs a signed-in user', async () => {
      assert.equal((await call(null, 'POST', '/applications/import', [made()])).status, 401)
    })
  })

  test('CORS allows the configured origin only, including the preflight', async () => {
    const preflight = (origin: string) =>
      fetch(`${base}/applications`, {
        method: 'OPTIONS',
        headers: {
          origin,
          'access-control-request-method': 'PATCH',
          'access-control-request-headers': 'content-type,x-dev-user-id',
        },
      })

    const allowed = await preflight('http://localhost:5173')
    assert.equal(allowed.status, 204)
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173')
    assert.match(allowed.headers.get('access-control-allow-methods') ?? '', /PATCH/)

    const denied = await preflight('https://evil.example')
    assert.equal(denied.headers.get('access-control-allow-origin'), null)

    const simple = await fetch(`${base}/health`, {
      headers: { origin: 'http://localhost:5173' },
    })
    assert.equal(simple.headers.get('access-control-allow-origin'), 'http://localhost:5173')
  })

  test('unknown routes and malformed JSON are handled', async () => {
    assert.equal((await call('alice', 'GET', '/nope')).status, 404)
    const res = await fetch(`${base}/applications`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-dev-user-id': 'alice',
      },
      body: '{not json',
    })
    assert.equal(res.status, 400)
  })
})
