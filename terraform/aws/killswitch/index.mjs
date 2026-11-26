// Runs when the kill-switch budget is exceeded: turns the API off and says so.
import { LambdaClient, PutFunctionConcurrencyCommand } from '@aws-sdk/client-lambda'
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns'

const lambda = new LambdaClient({})
const sns = new SNSClient({})

export const handler = async (event) => {
  const functionName = process.env.API_FUNCTION_NAME

  // Concurrency 0: every request is throttled (HTTP 503), nothing runs, nothing is billed.
  await lambda.send(new PutFunctionConcurrencyCommand({ FunctionName: functionName, ReservedConcurrentExecutions: 0 }))

  await sns.send(
    new PublishCommand({
      TopicArn: process.env.ALERTS_TOPIC_ARN,
      Subject: 'sendoff kill switch fired: API is off',
      Message: [
        `The spending budget was exceeded, so ${functionName} was set to concurrency 0.`,
        'To turn it back on, re-run the deploy (terraform apply resets the concurrency).',
        '',
        event.Records?.[0]?.Sns?.Message ?? '',
      ].join('\n'),
    }),
  )
}
