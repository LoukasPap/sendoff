import { Router } from 'express'
import { boardSettingsSchema, type SettingsRepository } from '../settings.ts'

/** The signed-in user's board settings. A user who never saved any gets the defaults. */
export function settingsRouter(repository: SettingsRepository): Router {
  const router = Router()

  router.get('/', async (req, res) => {
    res.json(await repository.get(req.userId))
  })

  // Replaces the settings as a whole; the client always sends both fields.
  router.put('/', async (req, res) => {
    const settings = boardSettingsSchema.parse(req.body)
    const saved = await repository.save(req.userId, settings)
    req.log.info('settings saved')
    res.json(saved)
  })

  return router
}
