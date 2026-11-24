// Entry point of the worker on AWS Lambda. SQS invokes it with a batch of messages.
// Locally the worker is `worker.ts`, which polls the queue itself.

import type { SQSEvent } from 'aws-lambda'
import { createActivityStore } from '../src/activity.ts'
import { loadConfig } from '../src/config.ts'
import { handleBatch } from '../src/handle-batch.ts'
import { createDocumentClient } from '../src/repository.ts'

// Created once per instance and reused for every invocation that instance handles.
const config = loadConfig()
const store = createActivityStore(createDocumentClient(config), config.ACTIVITY_TABLE_NAME)

export const handler = (event: SQSEvent) => handleBatch(event, store)
