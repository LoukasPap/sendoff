import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DeleteCommand, DynamoDBDocumentClient, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { decodeTime, ulid } from 'ulid'
import type { Config } from './config.ts'
import type { CreateApplication, ImportApplication, UpdateApplication } from './schemas.ts'

/** How many conditional writes an import runs at once. */
const IMPORT_CONCURRENCY = 25

/** What the API returns. Matches the frontend's `Application`, plus timestamps. */
export interface Application extends CreateApplication {
  id: string
  archived: boolean
  createdAt: string
  updatedAt: string
}

/** What is stored: the owner is part of the key, so every operation is scoped to one user. */
interface ApplicationItem extends Application {
  userId: string
}

export interface ApplicationRepository {
  list(userId: string): Promise<Application[]>
  create(userId: string, data: CreateApplication): Promise<Application>
  /**
   * Stores applications that already have ids. An id the user already has is skipped, never
   * overwritten, so importing the same set twice changes nothing. Returns what was added.
   */
  importMany(userId: string, items: ImportApplication[]): Promise<Application[]>
  /** Returns `null` when the user has no application with this id. */
  update(userId: string, id: string, patch: UpdateApplication): Promise<Application | null>
  /** Returns `false` when the user has no application with this id. */
  remove(userId: string, id: string): Promise<boolean>
}

export function createDocumentClient(config: Pick<Config, 'AWS_REGION' | 'DYNAMODB_ENDPOINT'>) {
  const local = config.DYNAMODB_ENDPOINT
  const client = new DynamoDBClient({
    region: config.AWS_REGION,
    // Local emulators accept any credentials; on AWS the SDK finds the role itself.
    ...(local && {
      endpoint: local,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    }),
  })
  return DynamoDBDocumentClient.from(client)
}

function toApplication({ userId: _owner, ...application }: ApplicationItem): Application {
  return application
}

export function createApplicationRepository(client: DynamoDBDocumentClient, tableName: string): ApplicationRepository {
  return {
    async list(userId) {
      const items: ApplicationItem[] = []
      let startKey: Record<string, unknown> | undefined
      do {
        const page = await client.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: 'userId = :me',
            FilterExpression: 'archived = :no',
            ExpressionAttributeValues: { ':me': userId, ':no': false },
            ExclusiveStartKey: startKey,
          }),
        )
        items.push(...((page.Items ?? []) as ApplicationItem[]))
        startKey = page.LastEvaluatedKey
      } while (startKey)
      return items.map(toApplication)
    },

    async create(userId, data) {
      const now = new Date().toISOString()
      const item: ApplicationItem = {
        ...data,
        userId,
        id: ulid(),
        archived: false,
        createdAt: now,
        updatedAt: now,
      }
      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: item,
          ConditionExpression: 'attribute_not_exists(id)',
        }),
      )
      return toApplication(item)
    },

    async importMany(userId, items) {
      const added: Application[] = []
      const now = Date.now()
      // One conditional write per item: BatchWrite cannot carry a condition. If one fails
      // part-way the request fails, and sending it again is safe because existing ids are skipped.
      for (let start = 0; start < items.length; start += IMPORT_CONCURRENCY) {
        await Promise.all(
          items.slice(start, start + IMPORT_CONCURRENCY).map(async (item) => {
            const stored: ApplicationItem = {
              ...item,
              userId,
              // The id carries when the browser made it. Never later than now.
              createdAt: new Date(Math.min(decodeTime(item.id), now)).toISOString(),
              updatedAt: new Date(now).toISOString(),
            }
            try {
              await client.send(
                new PutCommand({ TableName: tableName, Item: stored, ConditionExpression: 'attribute_not_exists(id)' }),
              )
              added.push(toApplication(stored))
            } catch (error) {
              if (!(error instanceof ConditionalCheckFailedException)) throw error
            }
          }),
        )
      }
      return added
    },

    async update(userId, id, patch) {
      const changes = { ...patch, updatedAt: new Date().toISOString() }
      const entries = Object.entries(changes).filter(([, value]) => value !== undefined)
      // Placeholders for every name: `status` and `role` are DynamoDB reserved words.
      const names = Object.fromEntries(entries.map(([key], index) => [`#f${index}`, key]))
      const values = Object.fromEntries(entries.map(([, value], index) => [`:v${index}`, value]))
      const assignments = entries.map((_, index) => `#f${index} = :v${index}`)
      try {
        const result = await client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { userId, id },
            UpdateExpression: `SET ${assignments.join(', ')}`,
            ConditionExpression: 'attribute_exists(id)',
            ExpressionAttributeNames: names,
            ExpressionAttributeValues: values,
            ReturnValues: 'ALL_NEW',
          }),
        )
        return toApplication(result.Attributes as ApplicationItem)
      } catch (error) {
        if (error instanceof ConditionalCheckFailedException) return null
        throw error
      }
    },

    async remove(userId, id) {
      try {
        await client.send(
          new DeleteCommand({
            TableName: tableName,
            Key: { userId, id },
            ConditionExpression: 'attribute_exists(id)',
          }),
        )
        return true
      } catch (error) {
        if (error instanceof ConditionalCheckFailedException) return false
        throw error
      }
    },
  }
}
