resource "aws_dynamodb_table" "applications" {
  name         = "applications"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "userId"
  range_key    = "id"

  attribute {
    name = "userId"
    type = "S"
  }

  attribute {
    name = "id"
    type = "S"
  }
}

resource "aws_sqs_queue" "send" {
  name = "send-queue"
}

resource "aws_sns_topic" "send" {
  name = "send-topic"
}

resource "aws_sns_topic_subscription" "send_to_queue" {
  topic_arn = aws_sns_topic.send.arn
  protocol  = "sqs"
  endpoint  = aws_sqs_queue.send.arn
}

resource "aws_cognito_user_pool" "main" {
  name = "sendoff"
}

resource "aws_cognito_user_pool_client" "web" {
  name         = "sendoff-web"
  user_pool_id = aws_cognito_user_pool.main.id

  token_validity_units {
    access_token  = "hours"
    id_token      = "hours"
    refresh_token = "days"
  }
}
