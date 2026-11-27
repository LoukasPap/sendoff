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

resource "aws_iam_role" "publisher" {
  name               = "sendoff-publisher"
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

resource "aws_iam_role_policy_attachment" "publisher_logs" {
  role       = aws_iam_role.publisher.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

# API: the table operations repository.ts and settings.ts use.
data "aws_iam_policy_document" "api" {
  statement {
    actions   = ["dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"]
    resources = [module.sendoff.applications_table_arn]
  }
  statement {
    actions   = ["dynamodb:GetItem", "dynamodb:PutItem"]
    resources = [module.sendoff.settings_table_arn]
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

# Publisher: read the stream (Lambda does it on its behalf), put events on the bus,
# and note records it gave up on in the DLQ.
data "aws_iam_policy_document" "publisher" {
  statement {
    actions   = ["dynamodb:DescribeStream", "dynamodb:GetRecords", "dynamodb:GetShardIterator"]
    resources = [module.sendoff.applications_stream_arn]
  }
  statement {
    actions   = ["dynamodb:ListStreams"]
    resources = ["*"]
  }
  statement {
    actions   = ["events:PutEvents"]
    resources = [module.sendoff.event_bus_arn]
  }
  statement {
    actions   = ["sqs:SendMessage"]
    resources = [module.sendoff.dlq_arn]
  }
}

resource "aws_iam_role_policy" "publisher" {
  name   = "sendoff-publisher"
  role   = aws_iam_role.publisher.id
  policy = data.aws_iam_policy_document.publisher.json
}