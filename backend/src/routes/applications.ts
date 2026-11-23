import { Router } from 'express'
import { HttpError } from '../errors.ts'
import { newEvent, type EventPublisher } from '../events.ts'
import type { ApplicationRepository } from '../repository.ts'
import {
  applicationIdSchema,
  createApplicationSchema,
  importApplicationsSchema,
  updateApplicationSchema,
  type ApplicationEvent,
} from '../schemas.ts'

/**
 * The row is already saved when this runs, so a failed publish must not fail the request:
 * the client would see an error for something that worked, and a retry would duplicate it.
 * Log and carry on. (The proper fix for losing events is an outbox / DynamoDB Streams.)
 */
async function publishSafely(publisher: EventPublisher, event: ApplicationEvent): Promise<void> {
  try {
    await publisher.publish(event)
  } catch (error) {
    console.error(`failed to publish ${event.type} (${event.eventId})`, error)
  }
}

/** Every handler passes `req.userId` (from the verified token) into the repository. */
export function applicationsRouter(repository: ApplicationRepository, publisher: EventPublisher): Router {
  const router = Router()

  router.get('/', async (req, res) => {
    res.json(await repository.list(req.userId))
  })

  router.post('/', async (req, res) => {
    const data = createApplicationSchema.parse(req.body)
    const created = await repository.create(req.userId, data)
    await publishSafely(publisher, newEvent('application.created', req.userId, created.id, data))
    res.status(201).json(created)
  })

  // Adds applications made in the browser as a guest, keeping their ids. Safe to repeat.
  router.post('/import', async (req, res) => {
    const items = importApplicationsSchema.parse(req.body)
    const added = await repository.importMany(req.userId, items)
    // Only what was added is announced. Parsing keeps just the fields of a created application.
    await Promise.all(
      added.map((app) =>
        publishSafely(
          publisher,
          newEvent('application.created', req.userId, app.id, createApplicationSchema.parse(app)),
        ),
      ),
    )
    res.json({ imported: added.length, skipped: items.length - added.length })
  })

  // Archiving is a patch: { "archived": true }.
  router.patch('/:id', async (req, res) => {
    const id = applicationIdSchema.parse(req.params.id)
    const patch = updateApplicationSchema.parse(req.body)
    const updated = await repository.update(req.userId, id, patch)
    if (!updated) throw new HttpError(404, 'Application not found.')
    const type = patch.archived === true ? 'application.archived' : 'application.updated'
    await publishSafely(publisher, newEvent(type, req.userId, id, patch))
    res.json(updated)
  })

  router.delete('/:id', async (req, res) => {
    const id = applicationIdSchema.parse(req.params.id)
    const removed = await repository.remove(req.userId, id)
    if (!removed) throw new HttpError(404, 'Application not found.')
    await publishSafely(publisher, newEvent('application.deleted', req.userId, id))
    res.status(204).end()
  })

  return router
}
