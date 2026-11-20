import { z } from 'zod'

export const STATUSES = ['Applied', 'Interview', 'Rejected', 'Offer'] as const

/** Mirrors the frontend's validation rules (frontend/src/lib/validation.ts). */
const fields = {
  role: z.string().trim().min(1, 'Enter a role.').max(200),
  company: z.string().trim().min(1, 'Enter a company.').max(200),
  salary: z.number().nonnegative('Salary can’t be negative.').nullable(),
  status: z.enum(STATUSES),
  foundAt: z.string().trim().max(500),
  notes: z
    .string()
    .max(10_000)
    .transform((text) => text.replace(/\r\n/g, '\n').trimEnd()),
  dateApplied: z.iso.date('Enter a valid date.').nullable(),
}

/** Body of `POST /applications`. Unknown keys (such as `userId`) are dropped. */
export const createApplicationSchema = z.object(fields)
export type CreateApplication = z.infer<typeof createApplicationSchema>

/** Body of `PATCH /applications/:id`: any non-empty subset of the fields, plus `archived`. */
export const updateApplicationSchema = z
  .object({ ...fields, archived: z.boolean() })
  .partial()
  .refine(
    (patch) => Object.keys(patch).length > 0,
    'Send at least one field to update.',
  )
export type UpdateApplication = z.infer<typeof updateApplicationSchema>

/** A ULID: 26 characters of Crockford base32. */
export const applicationIdSchema = z
  .string()
  .regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Invalid application id.')

export const applicationEventSchema = z.object({
  eventId: z.string().min(1),
  type: z.enum([
    'application.created',
    'application.updated',
    'application.deleted',
    'application.archived',
  ]),
  occurredAt: z.iso.datetime(),
  userId: z.string().min(1),
  applicationId: z.string().min(1),
  data: z.record(z.string(), z.unknown()).optional(),
})

export type ApplicationEvent = z.infer<typeof applicationEventSchema>
export type ApplicationEventType = ApplicationEvent['type']
