import express, { type Express } from 'express'
import { createAuthMiddleware } from './auth.ts'
import type { Config } from './config.ts'
import { errorHandler, notFound } from './errors.ts'
import type { ApplicationRepository } from './repository.ts'
import { applicationsRouter } from './routes/applications.ts'

export function buildApp(config: Config, repository: ApplicationRepository): Express {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '100kb' }))

  // Public: used by Docker, load balancers and monitoring.
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' })
  })

  app.use('/applications', createAuthMiddleware(config), applicationsRouter(repository))

  app.use(notFound)
  app.use(errorHandler)
  return app
}
