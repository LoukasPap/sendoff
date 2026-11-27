import { z } from 'zod'

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(0).max(65535).default(3001),
    /** Browser origins allowed to call the API, comma-separated. Defaults to the Vite dev server. */
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:5173')
      .transform((list) =>
        list
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    AWS_REGION: z.string().min(1).default('eu-central-1'),
    TABLE_NAME: z.string().min(1).default('applications'),
    ACTIVITY_TABLE_NAME: z.string().min(1).default('application-activity'),
    /** One item per user: their board settings. */
    SETTINGS_TABLE_NAME: z.string().min(1).default('user-settings'),
    /** Set to point the SDK at LocalStack or DynamoDB Local. Leave unset on AWS. */
    DYNAMODB_ENDPOINT: z.url().optional(),
    /** The EventBridge bus the publisher sends application events to. */
    EVENT_BUS_NAME: z.string().min(1).default('sendoff'),
    EVENTBRIDGE_ENDPOINT: z.url().optional(),
    SQS_QUEUE_URL: z.string().min(1).optional(),
    SQS_ENDPOINT: z.url().optional(),
    SQS_DLQ_URL: z.string().min(1).optional(),

    /** `cognito` verifies real Cognito tokens. `dev` trusts an `x-dev-user-id` header (never in production). */
    AUTH_MODE: z.enum(['cognito', 'dev']).default('cognito'),
    COGNITO_USER_POOL_ID: z.string().min(1).optional(),
    COGNITO_CLIENT_ID: z.string().min(1).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.AUTH_MODE === 'dev' && env.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_MODE'],
        message: 'AUTH_MODE=dev is not allowed in production',
      })
    }
    if (env.AUTH_MODE === 'cognito') {
      for (const key of ['COGNITO_USER_POOL_ID', 'COGNITO_CLIENT_ID'] as const) {
        if (!env[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when AUTH_MODE=cognito`,
          })
      }
    }
  })

export type Config = z.infer<typeof envSchema>

/** Reads and validates the environment once at startup, so a bad setup fails fast. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env)
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`).join('\n')
    throw new Error(`Invalid configuration:\n${problems}`)
  }
  return parsed.data
}
