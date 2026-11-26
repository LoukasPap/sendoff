import { buildApp } from './src/build-app.ts'
import { loadConfig } from './src/config.ts'
import { logger } from './src/logger.ts'
import { createApplicationRepository, createDocumentClient } from './src/repository.ts'

const config = loadConfig()
const repository = createApplicationRepository(createDocumentClient(config), config.TABLE_NAME)

buildApp(config, repository).listen(config.PORT, () => {
  logger.info({ port: config.PORT, auth: config.AUTH_MODE }, 'sendoff api listening')
})
