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

  # Every write lands in this stream; the publisher Lambda turns it into an event.
  stream_enabled   = true
  stream_view_type = "NEW_AND_OLD_IMAGES"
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

# One item per user: their board settings (hidden columns, stale-status threshold).
resource "aws_dynamodb_table" "user_settings" {
  name         = "user-settings"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "userId"

  attribute {
    name = "userId"
    type = "S"
  }
}

# The AI service's own table: one item per connected Gmail account (`gmail#<userId>`), and one per connection
# being made (`state#<nonce>`), which expires on its own after a few minutes.
resource "aws_dynamodb_table" "ai_integrations" {
  name         = "ai-integrations"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"

  attribute {
    name = "pk"
    type = "S"
  }

  ttl {
    attribute_name = "expiresAt"
    enabled        = true
  }
}

# Encrypts the Gmail refresh tokens before they are stored, so reading the table isn't enough to use them.
resource "aws_kms_key" "ai_tokens" {
  description = "Gmail refresh tokens held by the AI service"
}

resource "aws_kms_alias" "ai_tokens" {
  name          = "alias/sendoff-ai-tokens"
  target_key_id = aws_kms_key.ai_tokens.key_id
}

# Business events. The publisher puts them here; rules decide who gets them.
resource "aws_cloudwatch_event_bus" "main" {
  name = "sendoff"
}

# Every application event goes to the activity worker's queue.
resource "aws_cloudwatch_event_rule" "activity" {
  name           = "activity"
  event_bus_name = aws_cloudwatch_event_bus.main.name
  event_pattern = jsonencode({
    source = ["sendoff.applications"]
  })
}

resource "aws_cloudwatch_event_target" "activity_queue" {
  rule           = aws_cloudwatch_event_rule.activity.name
  event_bus_name = aws_cloudwatch_event_bus.main.name
  arn            = aws_sqs_queue.events.arn
  # Only the event itself, without EventBridge's envelope, so the worker reads it unchanged.
  input_path = "$.detail"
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
        Service = "events.amazonaws.com"
      }
      Action   = "sqs:SendMessage"
      Resource = aws_sqs_queue.events.arn
      Condition = {
        ArnEquals = {
          "aws:SourceArn" = aws_cloudwatch_event_rule.activity.arn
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

  # With Google configured, nobody can sign up with email + password, not even through
  # the public SignUp API. Google users are still created on their first sign-in.
  admin_create_user_config {
    allow_admin_create_user_only = var.google_client_id != null
  }
}

data "aws_region" "current" {}

# The hosted sign-in page the browser is sent to.
resource "aws_cognito_user_pool_domain" "main" {
  count        = var.hosted_ui_domain_prefix == null ? 0 : 1
  domain       = var.hosted_ui_domain_prefix
  user_pool_id = aws_cognito_user_pool.main.id
}

# "Continue with Google" on the hosted sign-in page.
resource "aws_cognito_identity_provider" "google" {
  count         = var.google_client_id == null ? 0 : 1
  user_pool_id  = aws_cognito_user_pool.main.id
  provider_name = "Google"
  provider_type = "Google"

  provider_details = {
    client_id        = var.google_client_id
    client_secret    = var.google_client_secret
    authorize_scopes = "openid email profile"

    # AWS fills these in for Google. Listed here so every plan doesn't show "1 to change".
    attributes_url                = "https://people.googleapis.com/v1/people/me?personFields="
    attributes_url_add_attributes = "true"
    authorize_url                 = "https://accounts.google.com/o/oauth2/v2/auth"
    oidc_issuer                   = "https://accounts.google.com"
    token_request_method          = "POST"
    token_url                     = "https://www.googleapis.com/oauth2/v4/token"
  }

  attribute_mapping = {
    email    = "email"
    name     = "name"
    picture  = "picture"
    username = "sub"
  }
}

resource "aws_cognito_user_pool_client" "web" {
  name         = "sendoff-web"
  user_pool_id = aws_cognito_user_pool.main.id

  # Browser sign-in: authorization code flow with PKCE. The client has no secret,
  # because a secret in a browser app is not secret.
  allowed_oauth_flows_user_pool_client = length(var.callback_urls) > 0
  allowed_oauth_flows                  = length(var.callback_urls) > 0 ? ["code"] : []
  allowed_oauth_scopes                 = length(var.callback_urls) > 0 ? ["openid", "email", "profile"] : []
  callback_urls                        = var.callback_urls
  logout_urls                          = var.logout_urls
  # Referencing the Google provider also makes Terraform create it first.
  supported_identity_providers = length(aws_cognito_identity_provider.google) > 0 ? aws_cognito_identity_provider.google[*].provider_name : ["COGNITO"]

  token_validity_units {
    access_token  = "hours"
    id_token      = "hours"
    refresh_token = "days"
  }
}
