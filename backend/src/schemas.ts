import { z } from 'zod'
import { dateSchema, historyFrom, statusHistorySchema, STATUSES } from './status-history.ts'

/** Mirrors the frontend's validation rules (frontend/src/lib/validation.ts). */
const fields = {
  role: z.string().trim().min(1, 'Enter a role.').max(200),
  company: z.string().trim().min(1, 'Enter a company.').max(200),
  salary: z.number().nonnegative('Salary can’t be negative.').nullable(),
  foundAt: z.string().trim().max(500),
  notes: z
    .string()
    .max(10_000)
    .transform((text) => text.replace(/\r\n/g, '\n').trimEnd()),
}

/** The plain fields of an application, besides its status history. */
export const FIELD_NAMES = Object.keys(fields) as (keyof typeof fields)[]

/**
 * Clients send `statusHistory`. Older clients send a single `status` and `dateApplied`
 * instead; they are still accepted and turned into a history. Remove once no client sends them.
 */
const legacyStatus = {
  status: z.enum(STATUSES).optional(),
  dateApplied: dateSchema.nullable().optional(),
}

/** A history from the request: the one sent, or the one the legacy fields stand for. */
const withHistory = <T extends { statusHistory?: unknown; status?: unknown; dateApplied?: unknown }>(
  schema: z.ZodType<T>,
) =>
  schema.transform(({ statusHistory, status, dateApplied, ...rest }, ctx) => {
    const parsed = statusHistorySchema.safeParse(
      statusHistory ?? historyFrom({ status: status as never, dateApplied: dateApplied as never }),
    )
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        ctx.addIssue({ ...issue, path: ['statusHistory', ...issue.path] } as never)
      return z.NEVER
    }
    return { ...rest, statusHistory: parsed.data }
  })

/** Body of `POST /applications`. Unknown keys (such as `userId`) are dropped. */
export const createApplicationSchema = withHistory(
  z.object({ ...fields, statusHistory: z.unknown().optional(), ...legacyStatus }),
)
export type CreateApplication = z.output<typeof createApplicationSchema>

/**
 * Body of `PATCH /applications/:id`: any non-empty subset of the fields, `archived`, and the
 * whole `statusHistory`. Legacy `status` / `dateApplied` are merged into the stored history
 * by the repository, since that needs the current one.
 */
export const updateApplicationSchema = z
  .object({ ...fields, statusHistory: statusHistorySchema, archived: z.boolean(), ...legacyStatus })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, 'Send at least one field to update.')
export type UpdateApplication = z.output<typeof updateApplicationSchema>

/**
 * A ULID: 26 characters of Crockford base32. The first one is at most 7, because the
 * timestamp is 48 bits; anything higher would make `decodeTime` throw.
 */
export const applicationIdSchema = z.string().regex(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/, 'Invalid application id.')

/** The most applications one import request may carry. The client sends larger sets in batches. */
export const MAX_IMPORT = 100

/**
 * Body of `POST /applications/import`: applications made in the browser as a guest, which
 * come with the ids the browser generated.
 */
export const importApplicationsSchema = z
  .array(
    withHistory(
      z.object({
        id: applicationIdSchema,
        ...fields,
        archived: z.boolean(),
        statusHistory: z.unknown().optional(),
        ...legacyStatus,
      }),
    ),
  )
  .max(MAX_IMPORT)
export type ImportApplication = z.output<typeof importApplicationsSchema>[number]

export const applicationEventSchema = z.object({
  eventId: z.string().min(1),
  type: z.enum(['application.created', 'application.updated', 'application.deleted', 'application.archived']),
  occurredAt: z.iso.datetime(),
  userId: z.string().min(1),
  applicationId: z.string().min(1),
  data: z.record(z.string(), z.unknown()).optional(),
})

export type ApplicationEvent = z.infer<typeof applicationEventSchema>
export type ApplicationEventType = ApplicationEvent['type']
