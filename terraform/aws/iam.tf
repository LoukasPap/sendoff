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
