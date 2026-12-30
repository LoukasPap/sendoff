import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import type { AddressInfo } from 'node:net'
import { CreateTableCommand, DeleteTableCommand } from '@aws-sdk/client-dynamodb'
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb'
import { buildApp } from '../src/build-app.ts'
import { loadConfig } from '../src/config.ts'
import { decodeTime, monotonicFactory } from 'ulid'
import { createApplicationRepository, createDocumentClient } from '../src/repository.ts'
import { createSettingsRepository } from '../src/settings.ts'

// Needs a DynamoDB endpoint, e.g. DYNAMODB_ENDPOINT=http://localhost:8765 npm test
const endpoint = process.env.DYNAMODB_ENDPOINT
const tableName = `applications-test-${Date.now()}`

const valid = {
  role: 'Frontend Engineer',
  company: 'Acme',
  salary: 62000,
  foundAt: 'LinkedIn',
  notes: 'Phone screen on Friday',
  statusHistory: [{ status: 'Applied', date: '2026-10-28' }],
}

/** The history with one more step at the end. */
const plus = (statusHistory: unknown[], status: string) => [...statusHistory, { status, date: null }]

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
    const settings = createSettingsRepository(client, 'unused-settings')
    server = buildApp(config, createApplicationRepository(client, tableName), settings).listen(0)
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
      statusHistory: plus(app.statusHistory, 'Interview'),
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

  test('the job link is optional, can be set, changed and removed', async () => {
    const app = await (await call('liam', 'POST', '/applications', valid)).json()
    assert.equal(app.url, undefined)

    const set = await call('liam', 'PATCH', `/applications/${app.id}`, { url: '  https://jobs.example.com/42  ' })
    assert.equal(set.status, 200)
    assert.equal((await set.json()).url, 'https://jobs.example.com/42', 'trimmed')

    const removed = await (await call('liam', 'PATCH', `/applications/${app.id}`, { url: '' })).json()
    assert.equal(removed.url, '')
    assert.equal(removed.role, valid.role, 'other fields are untouched')

    const withLink = await (await call('liam', 'POST', '/applications', { ...valid, url: 'http://example.com' })).json()
    assert.equal(withLink.url, 'http://example.com')
  })

  test('the recruiter name and email are optional and do not need each other', async () => {
    const app = await (await call('rhea', 'POST', '/applications', valid)).json()
    assert.equal(app.recruiterName, undefined)
    assert.equal(app.recruiterEmail, undefined)
    const patch = (body: object) => call('rhea', 'PATCH', `/applications/${app.id}`, body)

    const named = await (await patch({ recruiterName: '  Dana Reyes  ' })).json()
    assert.equal(named.recruiterName, 'Dana Reyes', 'trimmed')
    assert.equal(named.recruiterEmail, undefined)

    const both = await (await patch({ recruiterEmail: ' dana@example.com ' })).json()
    assert.equal(both.recruiterName, 'Dana Reyes')
    assert.equal(both.recruiterEmail, 'dana@example.com', 'trimmed')

    const emailOnly = await (await patch({ recruiterName: '' })).json()
    assert.equal(emailOnly.recruiterName, '')
    assert.equal(emailOnly.recruiterEmail, 'dana@example.com')

    assert.equal((await patch({ recruiterEmail: 'dana at example' })).status, 400)
    assert.equal((await (await patch({ recruiterEmail: '' })).json()).recruiterEmail, '')
  })

  test("a user cannot see, change or delete another user's application", async () => {
    const { id } = await (await call('alice', 'POST', '/applications', valid)).json()

    assert.deepEqual(await (await call('bob', 'GET', '/applications')).json(), [])
    assert.equal((await call('bob', 'PATCH', `/applications/${id}`, { notes: 'Mine now' })).status, 404)
    assert.equal((await call('bob', 'DELETE', `/applications/${id}`)).status, 404)

    const [still] = await (await call('alice', 'GET', '/applications')).json()
    assert.equal(still.id, id)
    assert.equal(still.status, 'Applied')
  })

  test('rejects invalid input with 400', async () => {
    const bad = [
      { ...valid, role: '   ' },
      { ...valid, statusHistory: [{ status: 'Hired', date: null }] },
      { ...valid, salary: -1 },
      { ...valid, statusHistory: [{ status: 'Applied', date: '2026-13-40' }] },
      { ...valid, salary: '62000' },
      { ...valid, url: 'javascript:alert(1)' },
      { ...valid, url: 'not a link' },
    ]
    for (const body of bad) {
      assert.equal((await call('alice', 'POST', '/applications', body)).status, 400, JSON.stringify(body))
    }
    assert.equal((await call('alice', 'PATCH', '/applications/01JC8K3M2XQ7H4N9V5T6R0ABCD', {})).status, 400)
    assert.equal(
      (
        await call('alice', 'PATCH', '/applications/not-an-id', {
          notes: 'Hello',
        })
      ).status,
      400,
    )
  })

  describe('salary range', () => {
    const patch = (user: string, id: string, body: unknown) => call(user, 'PATCH', `/applications/${id}`, body)
    const create = async (user: string, body: object) => (await call(user, 'POST', '/applications', body)).json()

    test('a single value or no salary has no maximum', async () => {
      assert.equal((await create('ray', valid)).salaryMax, null)
      const none = await create('ray', { ...valid, salary: null })
      assert.equal(none.salary, null)
      assert.equal(none.salaryMax, null)
      const explicit = await create('ray', { ...valid, salaryMax: null })
      assert.equal(explicit.salaryMax, null)
    })

    test('a range is saved, listed and can equal its low end', async () => {
      const app = await create('ray', { ...valid, salaryMax: 80000 })
      assert.equal(app.salary, 62000)
      assert.equal(app.salaryMax, 80000)
      const same = await create('ray', { ...valid, salaryMax: 62000 })
      assert.equal(same.salaryMax, 62000)
      const list = await (await call('ray', 'GET', '/applications')).json()
      assert.equal(list.find((a: { id: string }) => a.id === app.id).salaryMax, 80000)
    })

    test('rejects a maximum below the salary, without a salary, or negative', async () => {
      const bad = [
        { ...valid, salaryMax: 50000 },
        { ...valid, salary: null, salaryMax: 80000 },
        { ...valid, salaryMax: -1 },
        { ...valid, salaryMax: '80000' },
      ]
      for (const body of bad) {
        const reply = await call('sam', 'POST', '/applications', body)
        assert.equal(reply.status, 400, JSON.stringify(body))
      }
      const reply = await call('sam', 'POST', '/applications', { ...valid, salaryMax: 50000 })
      assert.deepEqual((await reply.json()).issues, [{ path: 'salaryMax', message: 'The maximum can’t be below the salary.' }])
    })

    test('a patch can set, change and remove the maximum, using the stored salary', async () => {
      const app = await create('tess', valid)
      const set = await patch('tess', app.id, { salaryMax: 90000 })
      assert.equal(set.status, 200)
      assert.deepEqual(
        [(await set.json()).salary, (await patch('tess', app.id, { salaryMax: 70000 }).then((r) => r.json())).salaryMax],
        [62000, 70000],
      )
      const cleared = await (await patch('tess', app.id, { salaryMax: null })).json()
      assert.equal(cleared.salaryMax, null)
      assert.equal(cleared.salary, 62000)
    })

    test('a patch with one end is checked against the stored other end', async () => {
      const app = await create('tess', { ...valid, salaryMax: 80000 })
      assert.equal((await patch('tess', app.id, { salaryMax: 50000 })).status, 400, 'maximum below the stored salary')
      assert.equal((await patch('tess', app.id, { salary: 90000 })).status, 400, 'salary above the stored maximum')
      const moved = await (await patch('tess', app.id, { salary: 70000 })).json()
      assert.deepEqual([moved.salary, moved.salaryMax], [70000, 80000])
      const both = await (await patch('tess', app.id, { salary: 95000, salaryMax: 120000 })).json()
      assert.deepEqual([both.salary, both.salaryMax], [95000, 120000])
      assert.equal((await patch('tess', app.id, { salary: 100000, salaryMax: 90000 })).status, 400)

      const unchanged = await (await call('tess', 'GET', '/applications')).json()
      const stored = unchanged.find((a: { id: string }) => a.id === app.id)
      assert.deepEqual([stored.salary, stored.salaryMax], [95000, 120000], 'a rejected patch changes nothing')
    })

    test('a maximum cannot be set on an application without a salary', async () => {
      const app = await create('tess', { ...valid, salary: null })
      assert.equal((await patch('tess', app.id, { salaryMax: 80000 })).status, 400)
      assert.equal((await patch('tess', app.id, { salary: null, salaryMax: 80000 })).status, 400)
      const ok = await (await patch('tess', app.id, { salary: 60000, salaryMax: 80000 })).json()
      assert.equal(ok.salaryMax, 80000)
    })

    test('removing the salary removes the maximum too', async () => {
      const app = await create('tess', { ...valid, salaryMax: 80000 })
      const after = await (await patch('tess', app.id, { salary: null })).json()
      assert.deepEqual([after.salary, after.salaryMax], [null, null])
    })

    test('patching the range of another or missing application is a 404', async () => {
      const app = await create('tess', valid)
      assert.equal((await patch('uma', app.id, { salaryMax: 90000 })).status, 404)
      assert.equal((await patch('tess', '01JC8K3M2XQ7H4N9V5T6R0ABCD', { salaryMax: 90000 })).status, 404)
    })

    test('a row saved before ranges reads as a single value and takes a range', async () => {
      const id = newId()
      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: {
            userId: 'vic',
            id,
            role: 'Engineer',
            company: 'Acme',
            salary: 50000,
            foundAt: '',
            notes: '',
            statusHistory: [{ id: 'step-1', status: 'Applied', date: '2026-10-28' }],
            archived: false,
            createdAt: '2026-10-28T10:00:00.000Z',
            updatedAt: '2026-10-28T10:00:00.000Z',
          },
        }),
      )
      const [row] = await (await call('vic', 'GET', '/applications')).json()
      assert.equal(row.salaryMax, null)
      const updated = await (await patch('vic', id, { salaryMax: 65000 })).json()
      assert.deepEqual([updated.salary, updated.salaryMax], [50000, 65000])
    })

    test('an import keeps the range, and rejects a bad one', async () => {
      const row = (extra: object) => ({ id: newId(), ...valid, archived: false, ...extra })
      const range = row({ salaryMax: 80000 })
      const single = row({})
      const imported = await call('wes', 'POST', '/applications/import', [range, single])
      assert.equal(imported.status, 200)
      const list = await (await call('wes', 'GET', '/applications')).json()
      const maxOf = (id: string) => list.find((a: { id: string }) => a.id === id).salaryMax
      assert.deepEqual([maxOf(range.id), maxOf(single.id)], [80000, null])
      const bad = await call('wes', 'POST', '/applications/import', [row({ salaryMax: 10 })])
      assert.equal(bad.status, 400)
    })
  })

  describe('status history', () => {
    const withHistory = (statusHistory: unknown) => ({ ...valid, statusHistory })

    test('without a history a new application starts at Applied; the old status fields are ignored', async () => {
      const { statusHistory: _history, ...fields } = valid
      const created = await call('judy', 'POST', '/applications', { ...fields, status: 'Offer', dateApplied: '2026-10-28' })
      assert.equal(created.status, 201)
      const app = await created.json()
      assert.deepEqual(
        app.statusHistory.map((s: { status: string; date: string | null }) => [s.status, s.date]),
        [['Applied', null]],
      )
      assert.equal(app.status, 'Applied')
      assert.equal(app.dateApplied, null)

      assert.equal(
        (await call('judy', 'PATCH', `/applications/${app.id}`, { status: 'Offer' })).status,
        400,
        'a status alone is nothing to update',
      )
      const edited = await (await call('judy', 'PATCH', `/applications/${app.id}`, { notes: 'Hi', status: 'Offer' })).json()
      assert.equal(edited.notes, 'Hi')
      assert.equal(edited.status, 'Applied')

      const offer = await (await call('judy', 'PATCH', `/applications/${app.id}`, { statusHistory: plus(app.statusHistory, 'Offer') })).json()
      assert.equal(offer.statusHistory[0].id, app.statusHistory[0].id, 'existing steps keep their ids')
      assert.equal(offer.status, 'Offer')
    })

    test('create and replace a whole history', async () => {
      const created = await call(
        'judy',
        'POST',
        '/applications',
        withHistory([
          { status: 'Applied', date: '2026-10-01' },
          { status: 'Interview', date: '2026-10-08' },
        ]),
      )
      assert.equal(created.status, 201)
      const app = await created.json()
      assert.equal(app.status, 'Interview')
      assert.equal(app.dateApplied, '2026-10-01')
      assert.ok(app.statusHistory.every((s: { id: string }) => s.id))

      const steps = [...app.statusHistory, { status: 'Offer', date: null }, { status: 'Accepted', date: '2026-10-20' }]
      const patched = await (await call('judy', 'PATCH', `/applications/${app.id}`, { statusHistory: steps })).json()
      assert.equal(patched.status, 'Accepted')
      assert.equal(patched.statusHistory.length, 4)
      assert.deepEqual(patched.statusHistory.slice(0, 2), app.statusHistory)
    })

    test('rejects histories that break the rules', async () => {
      const bad = [
        [],
        [{ status: 'Interview', date: null }],
        [
          { status: 'Applied', date: null },
          { status: 'Accepted', date: null },
        ],
        [
          { status: 'Applied', date: null },
          { status: 'Rejected', date: null },
          { status: 'Interview', date: null },
        ],
        [{ status: 'Applied', date: 'yesterday' }],
        Array.from({ length: 21 }, (_, i) => ({ status: i === 0 ? 'Applied' : 'Interview', date: null })),
        [
          { status: 'Applied', date: null },
          { status: 'Waiting', date: null },
        ],
      ]
      const { id } = await (await call('judy', 'POST', '/applications', valid)).json()
      for (const statusHistory of bad) {
        const label = JSON.stringify(statusHistory).slice(0, 80)
        assert.equal((await call('judy', 'POST', '/applications', withHistory(statusHistory))).status, 400, label)
        assert.equal((await call('judy', 'PATCH', `/applications/${id}`, { statusHistory })).status, 400, label)
      }
    })

    test('a row saved before histories is read as one and converted on the next status write', async () => {
      const id = newId()
      const { statusHistory: _history, ...fields } = valid
      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: {
            ...fields,
            status: 'Offer',
            dateApplied: '2026-10-28',
            userId: 'kate',
            id,
            archived: false,
            createdAt: '2026-10-28T00:00:00.000Z',
            updatedAt: '2026-10-28T00:00:00.000Z',
          },
        }),
      )
      const [old] = await (await call('kate', 'GET', '/applications')).json()
      assert.equal(old.status, 'Offer')
      assert.equal(old.dateApplied, '2026-10-28')
      assert.deepEqual(
        old.statusHistory.map((s: { id: string }) => s.id),
        ['legacy-applied', 'legacy-status'],
      )

      await call('kate', 'PATCH', `/applications/${id}`, { notes: 'Still waiting' })
      await call('kate', 'PATCH', `/applications/${id}`, { statusHistory: plus(old.statusHistory, 'Negotiation') })
      const { Item } = await client.send(new GetCommand({ TableName: tableName, Key: { userId: 'kate', id } }))
      assert.equal('status' in Item!, false)
      assert.equal('dateApplied' in Item!, false)
      assert.equal(Item!.notes, 'Still waiting')
      assert.deepEqual(
        Item!.statusHistory.map((s: { status: string }) => s.status),
        ['Applied', 'Offer', 'Negotiation'],
      )
    })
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
      const item = made()
      await call('dave', 'POST', '/applications/import', [item])
      await call('dave', 'PATCH', `/applications/${item.id}`, { statusHistory: plus(item.statusHistory, 'Offer') })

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
