import { GetCommand, PutCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { z } from 'zod'

/** Columns a user can hide on the board. Mirrors the frontend's HIDEABLE_FIELDS. */
export const HIDEABLE_FIELDS = ['foundAt', 'recruiter', 'notes', 'dateApplied'] as const

/** How a user's board looks. Body of `PUT /settings`, and what both settings endpoints return. */
export const boardSettingsSchema = z.object({
  hidden: z
    .array(z.enum(HIDEABLE_FIELDS))
    .refine((fields) => new Set(fields).size === fields.length, 'Hide each column once.'),
  /** Warn about an open application once its status hasn't changed for this many days. */
  staleDays: z.number().int('Enter whole days.').min(1).max(365),
})
export type BoardSettings = z.infer<typeof boardSettingsSchema>

/** What a user who never saved settings gets. Matches the frontend's DEFAULT_BOARD_SETTINGS. */
export const DEFAULT_SETTINGS: BoardSettings = { hidden: [], staleDays: 14 }

export interface SettingsRepository {
  /** The user's saved settings, or the defaults when nothing is saved. */
  get(userId: string): Promise<BoardSettings>
  /** Replaces the user's settings and returns them. */
  save(userId: string, settings: BoardSettings): Promise<BoardSettings>
}

/** One item per user in its own table, keyed by `userId`. */
export function createSettingsRepository(client: DynamoDBDocumentClient, tableName: string): SettingsRepository {
  return {
    async get(userId) {
      const { Item } = await client.send(new GetCommand({ TableName: tableName, Key: { userId } }))
      if (!Item) return DEFAULT_SETTINGS
      const { hidden, staleDays } = Item as Partial<BoardSettings>
      return { hidden: hidden ?? DEFAULT_SETTINGS.hidden, staleDays: staleDays ?? DEFAULT_SETTINGS.staleDays }
    },

    async save(userId, settings) {
      const { hidden, staleDays } = settings
      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: { userId, hidden, staleDays, updatedAt: new Date().toISOString() },
        }),
      )
      return { hidden, staleDays }
    },
  }
}
