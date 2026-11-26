// Entry point of the event publisher on AWS Lambda. The applications table's stream invokes
// it with a batch of changes; it publishes the matching events to the EventBridge bus.
// Locally the publisher is `publisher.ts`, which polls the stream itself.

import type { DynamoDBStreamEvent } from 'aws-lambda'
import { loadConfig } from '../src/config.ts'
import { createSendEntries, publishRecords } from '../src/publish-events.ts'

// Created once per instance and reused for every invocation that instance handles.
const config = loadConfig()
const send = createSendEntries(config)

export const handler = (event: DynamoDBStreamEvent) => publishRecords(event.Records, send, config.EVENT_BUS_NAME)
