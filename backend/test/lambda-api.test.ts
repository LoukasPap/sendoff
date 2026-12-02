import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { APIGatewayProxyEventV2, Context } from 'aws-lambda'
import serverless from 'serverless-http'
import { buildApp } from '../src/build-app.ts'
import { loadConfig } from '../src/config.ts'
import type { ApplicationRepository } from '../src/repository.ts'
import { DEFAULT_SETTINGS, type SettingsRepository } from '../src/settings.ts'

// Checks the Lambda adapter around Express with the event API Gateway (HTTP API) sends.
// No database: the repository is a stub.
const repository: ApplicationRepository = {
  async list(userId) {
    return [
      {
        id: `app-of-${userId}`,
        role: 'Engineer',
        company: 'Acme',
        salary: 1,
        salaryMax: null,
        status: 'Applied',
        foundAt: 'LinkedIn',
        notes: '',
        dateApplied: '2026-10-28',
        statusHistory: [{ id: 'step-1', status: 'Applied', date: '2026-10-28' }],
        archived: false,
        createdAt: '2026-10-28T00:00:00.000Z',
        updatedAt: '2026-10-28T00:00:00.000Z',
      },
    ]
  },
  async create() {
    throw new Error('not used')
  },
  async importMany() {
    throw new Error('not used')
  },
  async update() {
    throw new Error('not used')
  },
  async remove() {
    throw new Error('not used')
  },
}

const config = loadConfig({ AUTH_MODE: 'dev', NODE_ENV: 'test' })
const settings: SettingsRepository = {
  async get() {
    return DEFAULT_SETTINGS
  },
  async save() {
    throw new Error('not used')
  },
}
const handler = serverless(buildApp(config, repository, settings))

function httpApiEvent(method: string, path: string, headers: Record<string, string> = {}): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: '',
    headers,
    requestContext: { http: { method, path, protocol: 'HTTP/1.1', sourceIp: '127.0.0.1', userAgent: 'test' } },
    isBase64Encoded: false,
  } as unknown as APIGatewayProxyEventV2
}

const context = {} as Context

describe('Lambda API adapter', () => {
  test('serves the health check', async () => {
    const result = (await handler(httpApiEvent('GET', '/health'), context)) as { statusCode: number; body: string }

    assert.equal(result.statusCode, 200)
    assert.deepEqual(JSON.parse(result.body), { status: 'ok' })
  })

  test('routes an authenticated request to the Express app', async () => {
    const result = (await handler(httpApiEvent('GET', '/applications', { 'x-dev-user-id': 'alice' }), context)) as {
      statusCode: number
      body: string
    }

    assert.equal(result.statusCode, 200)
    assert.equal(JSON.parse(result.body)[0].id, 'app-of-alice')
  })

  test('rejects a request without credentials', async () => {
    const result = (await handler(httpApiEvent('GET', '/applications'), context)) as { statusCode: number }

    assert.equal(result.statusCode, 401)
  })
})
