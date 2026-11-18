import { buildApp } from './src/build-app.ts'
import { loadConfig } from './src/config.ts'
import { createPublisher } from './src/events.ts'
import { createApplicationRepository, createDocumentClient } from './src/repository.ts'

const config = loadConfig()
const repository = createApplicationRepository(createDocumentClient(config), config.TABLE_NAME)
const publisher = createPublisher(config)

buildApp(config, repository, publisher).listen(config.PORT, () => {
  console.log(`sendoff api listening on http://localhost:${config.PORT} (auth: ${config.AUTH_MODE})`)
})
