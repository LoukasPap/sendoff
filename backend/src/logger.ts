import { pino } from 'pino'

/**
 * One JSON object per line on stdout. On AWS, Lambda sends stdout to CloudWatch Logs, where
 * Logs Insights can filter on the fields (`level`, `status`, `userId`...). Set LOG_LEVEL to
 * `debug` for more, or `silent` to mute (the tests do).
 */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  // Never write credentials to the logs, even if a log line ends up carrying the headers.
  redact: ['req.headers.authorization', 'req.headers.cookie'],
})
