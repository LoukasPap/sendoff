locals {
  # Browser origins the API accepts. The deployed frontend's URL is added once it exists.
  cors_origins = [
    "http://localhost:5173",
    "https://${aws_cloudfront_distribution.frontend.domain_name}",
  ]
  # Settings both functions read at startup (see backend/src/config.ts).
  common_env = {
    NODE_ENV             = "production"
    NODE_OPTIONS         = "--enable-source-maps" # stack traces point at the TypeScript lines
    COGNITO_USER_POOL_ID = module.sendoff.user_pool_id
    COGNITO_CLIENT_ID    = module.sendoff.user_pool_client_id
  }
}

# Zip what `npm run build` produced (index.cjs and its source map).
data "archive_file" "api" {
  type        = "zip"
  source_dir  = "${path.module}/../../backend/dist/api"
  output_path = "${path.module}/../../backend/dist/api.zip"
}

data "archive_file" "worker" {
  type        = "zip"
  source_dir  = "${path.module}/../../backend/dist/worker"
  output_path = "${path.module}/../../backend/dist/worker.zip"
}

# Created here so logs expire. Otherwise Lambda makes the group itself and keeps logs forever.
resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/sendoff-api"
  retention_in_days = 14
}

resource "aws_cloudwatch_log_group" "worker" {
  name              = "/aws/lambda/sendoff-worker"
  retention_in_days = 14
}

resource "aws_lambda_function" "api" {
  function_name = "sendoff-api"
  role          = aws_iam_role.api.arn
  runtime       = "nodejs22.x"
  handler       = "index.handler" # file index.cjs, exported name `handler`
  architectures = ["arm64"]       # cheaper than x86, and the bundle is plain JavaScript
  memory_size   = 256
  timeout       = 10

  filename         = data.archive_file.api.output_path
  source_code_hash = data.archive_file.api.output_base64sha256 # redeploys when the zip changes

  environment {
    variables = merge(local.common_env, {
      TABLE_NAME    = module.sendoff.applications_table_name
      SNS_TOPIC_ARN = module.sendoff.topic_arn
      CORS_ORIGINS  = join(",", local.cors_origins)
    })
  }

  depends_on = [aws_cloudwatch_log_group.api]
}

resource "aws_lambda_function" "worker" {
  function_name = "sendoff-worker"
  role          = aws_iam_role.worker.arn
  runtime       = "nodejs22.x"
  handler       = "index.handler"
  architectures = ["arm64"]
  memory_size   = 128
  timeout       = 30 # must stay below the queue's 60 s visibility timeout

  filename         = data.archive_file.worker.output_path
  source_code_hash = data.archive_file.worker.output_base64sha256

  environment {
    variables = merge(local.common_env, {
      ACTIVITY_TABLE_NAME = module.sendoff.activity_table_name
    })
  }

  depends_on = [aws_cloudwatch_log_group.worker]
}

# Lambda polls the queue and calls the worker with batches of messages.
resource "aws_lambda_event_source_mapping" "worker" {
  event_source_arn = module.sendoff.queue_arn
  function_name    = aws_lambda_function.worker.arn
  batch_size       = 10 # up to 10 messages per invocation

  # Without this, one bad message would send the whole batch back to the queue.
  # With it, only the ids handleBatch returns as batchItemFailures are retried.
  function_response_types = ["ReportBatchItemFailures"]

  # At most 5 workers at once, so a burst can't overwhelm DynamoDB. The minimum allowed is 2.
  scaling_config {
    maximum_concurrency = 5
  }
}