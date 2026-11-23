import cors from 'cors'
import express, { type Express } from 'express'
import { createAuthMiddleware } from './auth.ts'
import type { Config } from './config.ts'
import { errorHandler, notFound } from './errors.ts'
import type { ApplicationRepository } from './repository.ts'
import { applicationsRouter } from './routes/applications.ts'
import type { EventPublisher } from './events.ts'

export function buildApp(config: Config, repository: ApplicationRepository, publisher: EventPublisher): Express {
  const app = express()
  app.disable('x-powered-by')
  // Before auth: browsers send the preflight OPTIONS request without credentials.
  app.use(
    cors({
      origin: config.CORS_ORIGINS,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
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

  app.use('/applications', createAuthMiddleware(config), applicationsRouter(repository, publisher))

  app.use(notFound)
  app.use(errorHandler)
  return app
}
