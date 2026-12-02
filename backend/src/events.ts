import { isDeepStrictEqual } from 'node:util'
import type { AttributeValue } from '@aws-sdk/client-dynamodb'
import { unmarshall } from '@aws-sdk/util-dynamodb'
import { monotonicFactory } from 'ulid'
import { applicationEventSchema, FIELD_NAMES, type ApplicationEvent, type ApplicationEventType } from './schemas.ts'
import { summarize, withStatusHistory } from './status-history.ts'

/** The EventBridge `source` of every application event. Rules match on it. */
export const EVENT_SOURCE = 'sendoff.applications'

// Plain ulid() sorts randomly within the same millisecond; this keeps ids increasing.
const ulid = monotonicFactory()

/** Builds an event with a fresh id. Used by tests; real events come from the table's stream. */
export function newEvent(
  type: ApplicationEventType,
  userId: string,
  applicationId: string,
  data?: Record<string, unknown>,
): ApplicationEvent {
  return {
    eventId: ulid(),
    type,
    occurredAt: new Date().toISOString(),
    userId,
    applicationId,
    data,
  }
}

/**
 * The part of a DynamoDB stream record read here. Both the event Lambda receives and the
 * SDK's GetRecords output (read by the local poller, `publisher.ts`) fit it.
 */
export interface StreamRecord {
  eventID?: string
  eventName?: string
  dynamodb?: {
    /** Seconds since the epoch in a Lambda event, a Date from the SDK. */
    ApproximateCreationDateTime?: number | Date
    NewImage?: Record<string, unknown>
    OldImage?: Record<string, unknown>
    SequenceNumber?: string
  }
}

type Item = Record<string, unknown>

/**
 * What the user typed: the fields of a new application, its status history, and the
 * current status and date applied read from that history.
 */
const CREATED_FIELDS: string[] = [...FIELD_NAMES, 'statusHistory', 'status', 'dateApplied']
/** What an update can change. Keys and timestamps are left out. */
const UPDATABLE_FIELDS = [...CREATED_FIELDS, 'archived']

/**
 * A stream image in today's shape, with the derived status and date applied. Rows saved
 * before histories are converted the way the API reads them, so old and new images compare.
 */
const toItem = (image: Record<string, unknown> | undefined): Item | undefined => {
  if (!image) return undefined
  const item = withStatusHistory(unmarshall(image as Record<string, AttributeValue>))
  // Rows saved before salary ranges have no `salaryMax`; they read as a single value.
  return { ...item, salaryMax: item.salaryMax ?? null, ...summarize(item.statusHistory) }
}

const pick = (item: Item, keys: string[]): Item =>
  Object.fromEntries(keys.filter((key) => key in item).map((key) => [key, item[key]]))

/** The fields whose value differs, with their new value. Deep compare: the history is a list of maps. */
const changes = (before: Item, after: Item): Item =>
  Object.fromEntries(
    UPDATABLE_FIELDS.filter((key) => !isDeepStrictEqual(before[key], after[key])).map((key) => [
      key,
      after[key] ?? null,
    ]),
  )

function approximateTime(value: number | Date | undefined): string {
  if (value === undefined) throw new Error('stream record has no ApproximateCreationDateTime')
  return (value instanceof Date ? value : new Date(value * 1000)).toISOString()
}

/**
 * Turns one stream record of the applications table into the event it stands for, or null
 * for a write that changed nothing a user sees. Needs the NEW_AND_OLD_IMAGES stream view.
 *
 * The event id is built from the record, not generated, so a record read twice (Lambda
 * retries) gives the same id and the activity log stores it once. It starts with the time,
 * so the log still sorts by time.
 */
export function toApplicationEvent(record: StreamRecord): ApplicationEvent | null {
  const { eventID, eventName, dynamodb } = record
  const after = toItem(dynamodb?.NewImage)
  const before = toItem(dynamodb?.OldImage)

  let type: ApplicationEventType
  let occurredAt: unknown
  let data: Item | undefined
  if (eventName === 'INSERT' && after) {
    type = 'application.created'
    occurredAt = after.updatedAt
    data = pick(after, CREATED_FIELDS)
  } else if (eventName === 'MODIFY' && before && after) {
    data = changes(before, after)
    if (Object.keys(data).length === 0) return null
    type = before.archived !== true && after.archived === true ? 'application.archived' : 'application.updated'
    occurredAt = after.updatedAt
  } else if (eventName === 'REMOVE' && before) {
    type = 'application.deleted'
    occurredAt = approximateTime(dynamodb?.ApproximateCreationDateTime)
  } else {
    throw new Error(`cannot read stream record ${eventID} (${eventName}): missing images`)
  }

  const item = (after ?? before)!
  return applicationEventSchema.parse({
    eventId: `${occurredAt}#${eventID}`,
    type,
    occurredAt,
    userId: item.userId,
    applicationId: item.id,
    data,
  })
}
