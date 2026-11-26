import { Router } from 'express'
import { HttpError } from '../errors.ts'
import type { ApplicationRepository } from '../repository.ts'
import {
  applicationIdSchema,
  createApplicationSchema,
  importApplicationsSchema,
  updateApplicationSchema,
} from '../schemas.ts'

/**
 * Every handler passes `req.userId` (from the verified token) into the repository.
 * Nothing here publishes events: every write reaches the table's stream, and the
 * publisher turns it into an event (see src/events.ts).
 */
export function applicationsRouter(repository: ApplicationRepository): Router {
  const router = Router()

  router.get('/', async (req, res) => {
    res.json(await repository.list(req.userId))
  })

  router.post('/', async (req, res) => {
    const data = createApplicationSchema.parse(req.body)
    const created = await repository.create(req.userId, data)
    req.log.info({ applicationId: created.id }, 'application created')
    res.status(201).json(created)
  })

  // Adds applications made in the browser as a guest, keeping their ids. Safe to repeat.
  router.post('/import', async (req, res) => {
    const items = importApplicationsSchema.parse(req.body)
    const added = await repository.importMany(req.userId, items)
    req.log.info({ imported: added.length, skipped: items.length - added.length }, 'applications imported')
    res.json({ imported: added.length, skipped: items.length - added.length })
  })

  // Archiving is a patch: { "archived": true }.
  router.patch('/:id', async (req, res) => {
    const id = applicationIdSchema.parse(req.params.id)
    const patch = updateApplicationSchema.parse(req.body)
    const updated = await repository.update(req.userId, id, patch)
    if (!updated) throw new HttpError(404, 'Application not found.')
    req.log.info({ applicationId: id }, 'application updated')
    res.json(updated)
  })

  router.delete('/:id', async (req, res) => {
    const id = applicationIdSchema.parse(req.params.id)
    const removed = await repository.remove(req.userId, id)
    if (!removed) throw new HttpError(404, 'Application not found.')
    req.log.info({ applicationId: id }, 'application deleted')
    res.status(204).end()
  })

  return router
}
