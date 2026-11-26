import {
  EventBridgeClient,
  PutEventsCommand,
  type PutEventsRequestEntry,
  type PutEventsResultEntry,
} from '@aws-sdk/client-eventbridge'
import type { DynamoDBBatchResponse } from 'aws-lambda'
import type { Config } from './config.ts'
import { EVENT_SOURCE, toApplicationEvent, type StreamRecord } from './events.ts'
import { logger } from './logger.ts'

/** PutEvents takes at most 10 entries per call. */
const MAX_ENTRIES = 10

/** Sends entries to EventBridge and returns one result per entry, in the same order. */
export type SendEntries = (entries: PutEventsRequestEntry[]) => Promise<PutEventsResultEntry[]>

export function createSendEntries(config: Pick<Config, 'AWS_REGION' | 'EVENTBRIDGE_ENDPOINT'>): SendEntries {
  const local = config.EVENTBRIDGE_ENDPOINT
  const client = new EventBridgeClient({
    region: config.AWS_REGION,
    ...(local && {
      endpoint: local,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    }),
  })
  return async (entries) => (await client.send(new PutEventsCommand({ Entries: entries }))).Entries ?? []
}

interface Pending {
  sequenceNumber: string
  eventId: string
  entry: PutEventsRequestEntry
}

/**
 * Publishes the events behind a batch of stream records to the bus, in order. It stops at
 * the first failure and reports that record, so Lambda retries the batch from there and
 * nothing is skipped. Records before it may then be published again; the activity log
 * stores each event id once.
 */
export async function publishRecords(
  records: StreamRecord[],
  send: SendEntries,
  busName: string,
): Promise<DynamoDBBatchResponse> {
  const failAt = (sequenceNumber: string): DynamoDBBatchResponse => ({
    batchItemFailures: [{ itemIdentifier: sequenceNumber }],
  })
  let pending: Pending[] = []
  let published = 0

  // Sends what is pending. Returns the sequence number of the first record that failed.
  async function flush(): Promise<string | undefined> {
    if (pending.length === 0) return undefined
    const sending = pending
    pending = []
    let results: PutEventsResultEntry[]
    try {
      results = await send(sending.map((item) => item.entry))
    } catch (err) {
      logger.error({ err, events: sending.length }, 'failed to publish events')
      return sending[0].sequenceNumber
    }
    const failed = sending.findIndex((_, i) => !results[i]?.EventId)
    if (failed === -1) {
      published += sending.length
      return undefined
    }
    published += failed
    const result = results[failed]
    logger.error(
      { eventId: sending[failed].eventId, errorCode: result?.ErrorCode, errorMessage: result?.ErrorMessage },
      'failed to publish event',
    )
    return sending[failed].sequenceNumber
  }

  for (const record of records) {
    const sequenceNumber = record.dynamodb?.SequenceNumber ?? ''
    let event
    try {
      event = toApplicationEvent(record)
    } catch (err) {
      const earlier = await flush()
      if (earlier) return failAt(earlier)
      logger.error({ err, eventID: record.eventID }, 'cannot turn stream record into an event')
      return failAt(sequenceNumber)
    }
    if (!event) continue

    pending.push({
      sequenceNumber,
      eventId: event.eventId,
      entry: {
        EventBusName: busName,
        Source: EVENT_SOURCE,
        DetailType: event.type,
        Detail: JSON.stringify(event),
        Time: new Date(event.occurredAt),
      },
    })
    if (pending.length === MAX_ENTRIES) {
      const failed = await flush()
      if (failed) return failAt(failed)
    }
  }

  const failed = await flush()
  if (failed) return failAt(failed)
  logger.info({ records: records.length, published }, 'stream batch published')
  return { batchItemFailures: [] }
}
