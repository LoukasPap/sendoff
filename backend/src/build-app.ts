import { randomUUID } from 'node:crypto'
import cors from 'cors'
import express, { type Express, type Request } from 'express'
import { pinoHttp } from 'pino-http'
import { createAuthMiddleware } from './auth.ts'
import type { Config } from './config.ts'
import { errorHandler, notFound } from './errors.ts'
import { logger } from './logger.ts'
import type { ApplicationRepository } from './repository.ts'
import { applicationsRouter } from './routes/applications.ts'
import { settingsRouter } from './routes/settings.ts'
import type { SettingsRepository } from './settings.ts'

export function buildApp(config: Config, repository: ApplicationRepository, settings: SettingsRepository): Express {
  const app = express()
  app.disable('x-powered-by')
  // One log line per request, written when the response finishes. It sits first so it also
  // covers rejected requests (401, 404...) and sets `req.log`, a logger tagged with the request id.
  app.use(
    pinoHttp({
      logger,
      // On Lambda this is the API Gateway request id (also in the Apigw-Requestid response header).
      genReqId: (req) => (req as { requestContext?: { requestId?: string } }).requestContext?.requestId ?? randomUUID(),
      // Health checks would drown out the real traffic.
      autoLogging: { ignore: (req) => req.url === '/health' },
      // The default says "request aborted" under serverless-http, whose fake request/response
      // fail pino-http's check, even though the response was sent normally.
      customSuccessMessage: () => 'request completed',
      customLogLevel: (_req, res, error) => (error || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      // Set by the auth middleware later in the chain, read here when the response is done.
      customProps: (req) => ({ userId: (req as Request).userId }),
      // Only what is useful, instead of every header.
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  )
  // Before auth: browsers send the preflight OPTIONS request without credentials.
  app.use(
    cors({
      origin: config.CORS_ORIGINS,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['content-type', 'authorization', 'x-dev-user-id'],
      maxAge: 600,
    }),
  )
  // Room for an import of MAX_IMPORT applications with long notes.
  app.use(express.json({ limit: '2mb' }))

  // Public: used by Docker, load balancers and monitoring.
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' })
  })

  const auth = createAuthMiddleware(config)
  app.use('/applications', auth, applicationsRouter(repository))
  app.use('/settings', auth, settingsRouter(settings))

  app.use(notFound)
  app.use(errorHandler)
  return app
}
