data "aws_iam_policy_document" "lambda_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "api" {
  name               = "sendoff-api"
  assume_role_policy = data.aws_iam_policy_document.lambda_trust.json
}

resource "aws_iam_role" "worker" {
  name               = "sendoff-worker"
  assume_role_policy = data.aws_iam_policy_document.lambda_trust.json
}

# Both write logs to CloudWatch. AWS keeps a ready-made policy for exactly that.
resource "aws_iam_role_policy_attachment" "api_logs" {
  role       = aws_iam_role.api.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy_attachment" "worker_logs" {
  role       = aws_iam_role.worker.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

# API: the four table operations repository.ts uses, and publishing events.
data "aws_iam_policy_document" "api" {
  statement {
    actions   = ["dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"]
    resources = [module.sendoff.applications_table_arn]
  }

  statement {
    actions   = ["sns:Publish"]
    resources = [module.sendoff.topic_arn]
  }
}

resource "aws_iam_role_policy" "api" {
  name   = "sendoff-api"
  role   = aws_iam_role.api.id
  policy = data.aws_iam_policy_document.api.json
}

# Worker: record activity, and read from the queue (Lambda polls it on the worker's behalf).
data "aws_iam_policy_document" "worker" {
  statement {
    actions   = ["dynamodb:PutItem"]
    resources = [module.sendoff.activity_table_arn]
  }
  statement {
    actions   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
    resources = [module.sendoff.queue_arn]
  }
}

resource "aws_iam_role_policy" "worker" {
  name   = "sendoff-worker"
  role   = aws_iam_role.worker.id
  policy = data.aws_iam_policy_document.worker.json
}

locals {
  # Browser origins the API accepts. The deployed frontend's URL is added once it exists.
  cors_origins = ["http://localhost:5173"]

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