import type { SQSBatchResponse, SQSEvent } from 'aws-lambda'
import type { ActivityStore } from './activity.ts'
import { logger } from './logger.ts'
import { processMessage } from './process-message.ts'

/**
 * Handles one batch of queue messages for the Lambda worker. Lambda deletes the messages that
 * succeeded and puts the ones listed in `batchItemFailures` back on the queue. After
 * `maxReceiveCount` tries the queue moves a message to the dead letter queue by itself, so an
 * invalid message needs no special handling here.
 */
export async function handleBatch(event: SQSEvent, store: ActivityStore): Promise<SQSBatchResponse> {
  const batchItemFailures: SQSBatchResponse['batchItemFailures'] = []

  for (const record of event.Records) {
    try {
      await processMessage(record.body, store)
    } catch (err) {
      logger.error({ err, messageId: record.messageId }, 'failed to process message')
      batchItemFailures.push({ itemIdentifier: record.messageId })
    }
  }

  logger.info({ received: event.Records.length, failed: batchItemFailures.length }, 'batch processed')
  return { batchItemFailures }
}
