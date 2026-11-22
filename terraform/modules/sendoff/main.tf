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

resource "aws_dynamodb_table" "application_activity" {
  name         = "application-activity"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "userId"
  range_key    = "eventId"

  attribute {
    name = "userId"
    type = "S"
  }

  attribute {
    name = "eventId"
    type = "S"
  }

}

# API publishes to this topic
resource "aws_sns_topic" "events" {
  name = "application-events"
}

# Delivers message from events topic to the events queue
resource "aws_sns_topic_subscription" "events_to_queue" {
  topic_arn            = aws_sns_topic.events.arn
  protocol             = "sqs"
  endpoint             = aws_sqs_queue.events.arn
  raw_message_delivery = true
}

# The events queue is subscribed to the events topic and consumes messages from it
resource "aws_sqs_queue" "events" {
  name = "application-events-worker"

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.events_dlq.arn
    maxReceiveCount     = 3
  })

  visibility_timeout_seconds = 60
}

resource "aws_sqs_queue_policy" "events" {
  queue_url = aws_sqs_queue.events.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Principal = {
        Service = "sns.amazonaws.com"
      }
      Action   = "sqs:SendMessage"
      Resource = aws_sqs_queue.events.arn
      Condition = {
        ArnEquals = {
          "aws:SourceArn" = aws_sns_topic.events.arn
        }
      }
    }]
  })
}

# The dead letter queue for failed messages from the events queue
resource "aws_sqs_queue" "events_dlq" {
  name                      = "events-dlq"
  message_retention_seconds = 1209600 # 14 days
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
