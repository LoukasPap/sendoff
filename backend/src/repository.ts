import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import { decodeTime, ulid } from 'ulid'
import { ZodError } from 'zod'
import type { Config } from './config.ts'
import { salaryRangeError } from './schemas.ts'
import type { CreateApplication, ImportApplication, UpdateApplication } from './schemas.ts'
import { summarize, withStatusHistory, type Status } from './status-history.ts'

/** How many conditional writes an import runs at once. */
const IMPORT_CONCURRENCY = 25

/**
 * What is stored: the owner is part of the key, so every operation is scoped to one user.
 * Rows saved before status histories have `status` and `dateApplied` instead of
 * `statusHistory`; `toApplication` converts them, and the next history write replaces them.
 */
interface ApplicationItem extends CreateApplication {
  userId: string
  id: string
  archived: boolean
  createdAt: string
  updatedAt: string
}

/**
 * What the API returns: the stored fields plus the current `status` and `dateApplied`,
 * read from the history so they can never disagree with it.
 */
export interface Application extends Omit<ApplicationItem, 'userId'> {
  status: Status
  dateApplied: string | null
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

export function toApplication(row: object): Application {
  const { userId: _owner, ...application } = withStatusHistory(
    row as Record<string, unknown>,
  ) as unknown as ApplicationItem
  // Rows saved before salary ranges have no `salaryMax`.
  return { ...application, salaryMax: application.salaryMax ?? null, ...summarize(application.statusHistory) }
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
      // Without a salary there is no range: clearing it clears the maximum too.
      if (patch.salary === null && patch.salaryMax === undefined) patch = { ...patch, salaryMax: null }
      // A patch with one end of the range is checked against the stored other end.
      const oneEnd =
        (typeof patch.salary === 'number' && patch.salaryMax === undefined) ||
        (typeof patch.salaryMax === 'number' && patch.salary === undefined)
      if (oneEnd) {
        const { Item } = await client.send(new GetCommand({ TableName: tableName, Key: { userId, id } }))
        if (!Item) return null
        const message = salaryRangeError(patch.salary ?? Item.salary ?? null, patch.salaryMax ?? Item.salaryMax ?? null)
        if (message) throw new ZodError([{ code: 'custom', message, path: ['salaryMax'], input: patch }])
      }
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
            // A history replaces the single status and date applied of a row saved before histories.
            UpdateExpression:
              `SET ${assignments.join(', ')}` + (patch.statusHistory ? ' REMOVE #legacyStatus, #legacyDate' : ''),
            ConditionExpression: 'attribute_exists(id)',
            ExpressionAttributeNames: {
              ...names,
              ...(patch.statusHistory && { '#legacyStatus': 'status', '#legacyDate': 'dateApplied' }),
            },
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
