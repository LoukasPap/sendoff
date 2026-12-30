import { z } from 'zod'
import { historyFrom, statusHistorySchema, type StatusStep } from './status-history.ts'

/** Mirrors the frontend's validation rules (frontend/src/lib/validation.ts). */
const fields = {
  role: z.string().trim().min(1, 'Enter a role.').max(200),
  company: z.string().trim().min(1, 'Enter a company.').max(200),
  /** The salary, or the low end of a range. */
  salary: z.number().nonnegative('Salary can’t be negative.').nullable(),
  /** The high end of a range. Only with a `salary`, and never below it. Null or absent: a single value. */
  salaryMax: z.number().nonnegative('Salary can’t be negative.').nullable().optional(),
  foundAt: z.string().trim().max(500),
  notes: z
    .string()
    .max(10_000)
    .transform((text) => text.replace(/\r\n/g, '\n').trimEnd()),
  /** The job posting. Optional: rows saved before it have none. Empty removes it. */
  url: z.string().trim().max(2000).refine(isLink, 'Enter a link that starts with http:// or https://.').optional(),
  /**
   * Who to follow up with. The name and the email are each optional and don't need each other.
   * Rows saved before them have neither. Empty removes one.
   */
  recruiterName: z.string().trim().max(200).optional(),
  recruiterEmail: z.string().trim().max(254).refine(isEmail, 'Enter a valid email address.').optional(),
}

function isEmail(text: string): boolean {
  return text === '' || z.email().safeParse(text).success
}

function isLink(text: string): boolean {
  if (text === '') return true
  try {
    const { protocol } = new URL(text)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

/** Why a salary and its maximum don't make a range, or null when they do. */
export function salaryRangeError(salary: number | null, salaryMax: number | null): string | null {
  if (salaryMax === null) return null
  if (salary === null) return 'Enter a salary before its maximum.'
  return salaryMax < salary ? 'The maximum can’t be below the salary.' : null
}

/**
 * Checks the range when the object carries both ends. A patch with only one of them is
 * checked against the stored row by the repository.
 */
const checkRange = (
  value: { salary?: number | null; salaryMax?: number | null },
  ctx: z.core.$RefinementCtx,
) => {
  if (value.salary === undefined || value.salaryMax == null) return
  const message = salaryRangeError(value.salary, value.salaryMax)
  if (message) ctx.addIssue({ code: 'custom', message, path: ['salaryMax'] })
}

/** The plain fields of an application, besides its status history. */
export const FIELD_NAMES = Object.keys(fields) as (keyof typeof fields)[]

/**
 * The status is sent as a whole `statusHistory`. Without one, a new application starts with a
 * single Applied step. The derived `status` and `dateApplied` are read-only: like any unknown
 * key, they are dropped from a request.
 */
const history = { statusHistory: statusHistorySchema.optional() }
const withDefaults = <T extends { statusHistory?: StatusStep[]; salaryMax?: number | null }>({
  statusHistory,
  salaryMax,
  ...rest
}: T) => ({
  ...rest,
  salaryMax: salaryMax ?? null,
  statusHistory: statusHistory ?? historyFrom({}),
})

/** Body of `POST /applications`. Unknown keys (such as `userId`) are dropped. */
export const createApplicationSchema = z
  .object({ ...fields, ...history })
  .superRefine(checkRange)
  .transform(withDefaults)
export type CreateApplication = z.output<typeof createApplicationSchema>

/**
 * Body of `PATCH /applications/:id`: any non-empty subset of the fields, `archived`, and the
 * whole `statusHistory`.
 */
export const updateApplicationSchema = z
  .object({ ...fields, statusHistory: statusHistorySchema, archived: z.boolean() })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, 'Send at least one field to update.')
  .superRefine(checkRange)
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
    z
      .object({ id: applicationIdSchema, ...fields, archived: z.boolean(), ...history })
      .superRefine(checkRange)
      .transform(withDefaults),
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
