// Local stand-in for the publisher Lambda: reads the applications table's stream on LocalStack
// and publishes the events to the bus, like Lambda's stream trigger does on AWS.

import { DescribeTableCommand } from '@aws-sdk/client-dynamodb'
import {
  DescribeStreamCommand,
  DynamoDBStreamsClient,
  GetRecordsCommand,
  GetShardIteratorCommand,
} from '@aws-sdk/client-dynamodb-streams'
import { loadConfig } from './src/config.ts'
import { logger } from './src/logger.ts'
import { createSendEntries, publishRecords } from './src/publish-events.ts'
import { createDocumentClient } from './src/repository.ts'

const config = loadConfig()
const local = config.DYNAMODB_ENDPOINT
if (!local) throw new Error('DYNAMODB_ENDPOINT is required: on AWS the publisher runs as a Lambda')

const documentClient = createDocumentClient(config)
const streams = new DynamoDBStreamsClient({
  region: config.AWS_REGION,
  endpoint: local,
  credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
})
const send = createSendEntries(config)

const { Table } = await documentClient.send(new DescribeTableCommand({ TableName: config.TABLE_NAME }))
const streamArn = Table?.LatestStreamArn
if (!streamArn) throw new Error(`table ${config.TABLE_NAME} has no stream: apply terraform/local`)

let shuttingDown = false
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    logger.info({ signal }, 'shutdown requested')
    shuttingDown = true
  })
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Where reading continues in each shard. */
const iterators = new Map<string, string>()
/** Shards read to their end (closed by DynamoDB when it splits a shard). */
const finished = new Set<string>()
let started = false

// Shards open at start are read from now on; shards that appear later, from their start.
async function findShards() {
  const { StreamDescription } = await streams.send(new DescribeStreamCommand({ StreamArn: streamArn }))
  for (const shard of StreamDescription?.Shards ?? []) {
    const shardId = shard.ShardId
    if (!shardId || iterators.has(shardId) || finished.has(shardId)) continue
    if (!started && shard.SequenceNumberRange?.EndingSequenceNumber) {
      finished.add(shardId)
      continue
    }
    const { ShardIterator } = await streams.send(
      new GetShardIteratorCommand({
        StreamArn: streamArn,
        ShardId: shardId,
        ShardIteratorType: started ? 'TRIM_HORIZON' : 'LATEST',
      }),
    )
    if (ShardIterator) iterators.set(shardId, ShardIterator)
  }
  started = true
}

logger.info({ streamArn, bus: config.EVENT_BUS_NAME }, 'publisher started')
while (!shuttingDown) {
  try {
    await findShards()
    for (const [shardId, iterator] of iterators) {
      const { Records = [], NextShardIterator } = await streams.send(new GetRecordsCommand({ ShardIterator: iterator }))
      if (Records.length > 0) {
        const { batchItemFailures } = await publishRecords(Records, send, config.EVENT_BUS_NAME)
        // Keep the old iterator: the same records are read again next round.
        if (batchItemFailures.length > 0) continue
      }
      if (NextShardIterator) iterators.set(shardId, NextShardIterator)
      else {
        iterators.delete(shardId)
        finished.add(shardId)
      }
    }
    await sleep(1000)
  } catch (err) {
    logger.error({ err }, 'failed to read the stream')
    await sleep(5000)
  }
}

streams.destroy()
documentClient.destroy()
logger.info('publisher stopped')
