import { buildApp } from './src/build-app.ts'
import { loadConfig } from './src/config.ts'
import { logger } from './src/logger.ts'
import { createApplicationRepository, createDocumentClient } from './src/repository.ts'
import { createSettingsRepository } from './src/settings.ts'

const config = loadConfig()
const client = createDocumentClient(config)
const repository = createApplicationRepository(client, config.TABLE_NAME)
const settings = createSettingsRepository(client, config.SETTINGS_TABLE_NAME)

buildApp(config, repository, settings).listen(config.PORT, () => {
  logger.info({ port: config.PORT, auth: config.AUTH_MODE }, 'sendoff api listening')
})
