// Runs when the kill-switch budget is exceeded: turns the APIs off and says so.
import { LambdaClient, PutFunctionConcurrencyCommand } from '@aws-sdk/client-lambda'
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns'

const lambda = new LambdaClient({})
const sns = new SNSClient({})

export const handler = async (event) => {
  const functionNames = process.env.FUNCTION_NAMES.split(',').filter(Boolean)

  // Concurrency 0: every request is throttled (HTTP 503), nothing runs, nothing is billed.
  // Each function separately, so one failure doesn't leave the others running.
  const results = await Promise.allSettled(
    functionNames.map((name) =>
      lambda.send(new PutFunctionConcurrencyCommand({ FunctionName: name, ReservedConcurrentExecutions: 0 })),
    ),
  )
  const failed = functionNames.filter((_, index) => results[index].status === 'rejected')

  await sns.send(
    new PublishCommand({
      TopicArn: process.env.ALERTS_TOPIC_ARN,
      Subject: failed.length
        ? 'sendoff kill switch fired, but some functions are still on'
        : 'sendoff kill switch fired: APIs are off',
      Message: [
        `The spending budget was exceeded, so these functions were set to concurrency 0:`,
        ...functionNames.map((name) => `  ${name}: ${failed.includes(name) ? 'FAILED, turn it off by hand' : 'off'}`),
        'To turn them back on, re-run the deploy (terraform apply resets the concurrency).',
        '',
        event.Records?.[0]?.Sns?.Message ?? '',
      ].join('\n'),
    }),
  )

  // Fail the invocation too, so the error shows in the logs and SNS retries.
  if (failed.length) throw new Error(`Could not switch off: ${failed.join(', ')}`)
}
