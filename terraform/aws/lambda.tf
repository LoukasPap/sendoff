locals {
  # Browser origins the API accepts: local development, the CloudFront address and the site's domain.
  cors_origins = concat(
    [
      "http://localhost:5173",
      "https://${aws_cloudfront_distribution.frontend.domain_name}",
    ],
    [for host in local.site_hosts : "https://${host}"],
  )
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

data "archive_file" "publisher" {
  type        = "zip"
  source_dir  = "${path.module}/../../backend/dist/publisher"
  output_path = "${path.module}/../../backend/dist/publisher.zip"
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

resource "aws_cloudwatch_log_group" "publisher" {
  name              = "/aws/lambda/sendoff-publisher"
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
      TABLE_NAME          = module.sendoff.applications_table_name
      SETTINGS_TABLE_NAME = module.sendoff.settings_table_name
      CORS_ORIGINS        = join(",", local.cors_origins)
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

resource "aws_lambda_function" "publisher" {
  function_name = "sendoff-publisher"
  role          = aws_iam_role.publisher.arn
  runtime       = "nodejs22.x"
  handler       = "index.handler"
  architectures = ["arm64"]
  memory_size   = 128
  timeout       = 30

  filename         = data.archive_file.publisher.output_path
  source_code_hash = data.archive_file.publisher.output_base64sha256

  environment {
    variables = merge(local.common_env, {
      EVENT_BUS_NAME = module.sendoff.event_bus_name
    })
  }

  depends_on = [aws_cloudwatch_log_group.publisher]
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


# Lambda reads the table's stream and calls the publisher with batches of changes.
resource "aws_lambda_event_source_mapping" "publisher" {
  event_source_arn  = module.sendoff.applications_stream_arn
  function_name     = aws_lambda_function.publisher.arn
  starting_position = "LATEST"
  batch_size        = 100

  # Retry from the record publishRecords reports, not the whole batch.
  function_response_types = ["ReportBatchItemFailures"]
  # A batch that keeps failing is split in half until the bad record is alone.
  bisect_batch_on_function_error = true
  maximum_retry_attempts         = 5

  # Records given up on are noted in the DLQ, which fires the DLQ alarm.
  destination_config {
    on_failure {
      destination_arn = module.sendoff.dlq_arn
    }
  }
}
