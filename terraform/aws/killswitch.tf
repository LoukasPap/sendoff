data "aws_caller_identity" "current" {}

# Its own topic, so only the budget can trigger it (not the CloudWatch alarms).
resource "aws_sns_topic" "killswitch" {
  name = "sendoff-killswitch"
}

# AWS Budgets needs permission to publish, limited to budgets in this account.
data "aws_iam_policy_document" "killswitch_topic" {
  statement {
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.killswitch.arn]
    principals {
      type        = "Service"
      identifiers = ["budgets.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_sns_topic_policy" "killswitch" {
  arn    = aws_sns_topic.killswitch.arn
  policy = data.aws_iam_policy_document.killswitch_topic.json
}

# In USD; budgets don't do EUR. Billing data lags hours, so it fires late, not instantly.
resource "aws_budgets_budget" "killswitch" {
  name         = "sendoff-killswitch"
  budget_type  = "COST"
  limit_amount = "40"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # Count usage before credits. By default credits are subtracted, so while the account has credits the
  # cost reads $0 and the switch would never fire, letting a runaway quietly use up the credits.
  cost_types {
    include_credit = false
  }

  notification {
    notification_type         = "ACTUAL"
    comparison_operator       = "GREATER_THAN"
    threshold                 = 100
    threshold_type            = "PERCENTAGE"
    subscriber_sns_topic_arns = [aws_sns_topic.killswitch.arn]
  }

  depends_on = [aws_sns_topic_policy.killswitch]
}

# What the switch turns off: the functions that answer requests and so can run up a bill. The stream
# publisher and the activity worker only follow API writes, and stopping them would lose events.
locals {
  killswitch_functions = [aws_lambda_function.api, aws_lambda_function.ai_api]
}

# The function
data "archive_file" "killswitch" {
  type        = "zip"
  source_file = "${path.module}/killswitch/index.mjs"
  output_path = "${path.module}/../../backend/dist/killswitch.zip"
}

resource "aws_cloudwatch_log_group" "killswitch" {
  name              = "/aws/lambda/sendoff-killswitch"
  retention_in_days = 14
}

resource "aws_iam_role" "killswitch" {
  name               = "sendoff-killswitch"
  assume_role_policy = data.aws_iam_policy_document.lambda_trust.json
}

resource "aws_iam_role_policy_attachment" "killswitch_logs" {
  role       = aws_iam_role.killswitch.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

# Only what it needs: switch off these functions, and send to the alerts topic.
data "aws_iam_policy_document" "killswitch" {
  statement {
    actions   = ["lambda:PutFunctionConcurrency"]
    resources = [for function in local.killswitch_functions : function.arn]
  }
  statement {
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.alerts.arn]
  }
}

resource "aws_iam_role_policy" "killswitch" {
  role   = aws_iam_role.killswitch.id
  policy = data.aws_iam_policy_document.killswitch.json
}

resource "aws_lambda_function" "killswitch" {
  function_name = "sendoff-killswitch"
  role          = aws_iam_role.killswitch.arn
  runtime       = "nodejs22.x"
  handler       = "index.handler"
  architectures = ["arm64"]
  timeout       = 30

  filename         = data.archive_file.killswitch.output_path
  source_code_hash = data.archive_file.killswitch.output_base64sha256

  environment {
    variables = {
      FUNCTION_NAMES   = join(",", [for function in local.killswitch_functions : function.function_name])
      ALERTS_TOPIC_ARN = aws_sns_topic.alerts.arn
    }
  }

  depends_on = [aws_cloudwatch_log_group.killswitch]
}

# Connect the topic to the function, and let SNS invoke it.
resource "aws_sns_topic_subscription" "killswitch" {
  topic_arn = aws_sns_topic.killswitch.arn
  protocol  = "lambda"
  endpoint  = aws_lambda_function.killswitch.arn
}

resource "aws_lambda_permission" "killswitch_sns" {
  statement_id  = "AllowSnsInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.killswitch.function_name
  principal     = "sns.amazonaws.com"
  source_arn    = aws_sns_topic.killswitch.arn
}