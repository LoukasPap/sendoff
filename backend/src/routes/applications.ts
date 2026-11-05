import { Router } from 'express'
import { HttpError } from '../errors.ts'
import type { ApplicationRepository } from '../repository.ts'
import { applicationIdSchema, createApplicationSchema, updateApplicationSchema } from '../schemas.ts'

/** Every handler passes `req.userId` (from the verified token) into the repository. */
export function applicationsRouter(repository: ApplicationRepository): Router {
  const router = Router()

  router.get('/', async (req, res) => {
    res.json(await repository.list(req.userId))
  })

  router.post('/', async (req, res) => {
    const data = createApplicationSchema.parse(req.body)
    res.status(201).json(await repository.create(req.userId, data))
  })

  // Archiving is a patch: { "archived": true }.
  router.patch('/:id', async (req, res) => {
    const id = applicationIdSchema.parse(req.params.id)
    const patch = updateApplicationSchema.parse(req.body)
    const updated = await repository.update(req.userId, id, patch)
    if (!updated) throw new HttpError(404, 'Application not found.')
    res.json(updated)
  })

  router.delete('/:id', async (req, res) => {
    const id = applicationIdSchema.parse(req.params.id)
    const removed = await repository.remove(req.userId, id)
    if (!removed) throw new HttpError(404, 'Application not found.')
    res.status(204).end()
  })

  return router
}
