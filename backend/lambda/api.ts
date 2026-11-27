// Entry point of the API on AWS Lambda. API Gateway invokes it once per HTTP request, and
// serverless-http turns that event into a request for the Express app and the response back.
// Locally the API is `app.ts`, which listens on a port.

import serverless from 'serverless-http'
import { buildApp } from '../src/build-app.ts'
import { loadConfig } from '../src/config.ts'
import { createApplicationRepository, createDocumentClient } from '../src/repository.ts'
import { createSettingsRepository } from '../src/settings.ts'

// Created once per instance and reused for every request that instance handles.
const config = loadConfig()
const client = createDocumentClient(config)
const repository = createApplicationRepository(client, config.TABLE_NAME)
const settings = createSettingsRepository(client, config.SETTINGS_TABLE_NAME)

export const handler = serverless(buildApp(config, repository, settings))
