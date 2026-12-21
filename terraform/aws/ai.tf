# The AI service (ai/): its secrets, and later its Lambda and route.

# Read by the AI Lambda once per cold start (LLM_API_KEY_PARAMETER), so the key never shows in its settings.
resource "aws_ssm_parameter" "groq_api_key" {
  name        = "/sendoff/groq-api-key"
  description = "Groq API key for the AI service"
  type        = "SecureString" # encrypted with the account's default aws/ssm key, which is free

  # Write-only: sent to SSM on create, or when the version changes, and never stored in the state.
  value_wo         = var.groq_api_key
  value_wo_version = var.groq_api_key_version
}

# The secret of the Google client that also does sign-in; connecting Gmail uses the same one. A plain `value`,
# because Cognito's Google provider already keeps it in the state, and this way a new secret is sent by itself.
resource "aws_ssm_parameter" "google_client_secret" {
  name        = "/sendoff/google-client-secret"
  description = "Google OAuth client secret for connecting Gmail"
  type        = "SecureString"
  value       = var.google_client_secret
}

# The image to run, pinned by digest so the function changes only when a different image is chosen.
data "aws_ecr_image" "ai" {
  repository_name = aws_ecr_repository.ai.name
  image_tag       = var.ai_image_tag
  most_recent     = var.ai_image_tag == null ? true : null
}

resource "aws_cloudwatch_log_group" "ai_api" {
  name              = "/aws/lambda/sendoff-ai-api"
  retention_in_days = 14
}

resource "aws_iam_role" "ai_api" {
  name               = "sendoff-ai-api"
  assume_role_policy = data.aws_iam_policy_document.lambda_trust.json
}

resource "aws_iam_role_policy_attachment" "ai_api_logs" {
  role       = aws_iam_role.ai_api.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

# Its own secrets, table and encryption key. It has no access to the applications table: the Node API is that
# table's only writer, and a feature that needs to read it adds read access only.
data "aws_iam_policy_document" "ai_api" {
  statement {
    # Decrypting with the account's default aws/ssm key needs no KMS permission when it goes through SSM.
    actions   = ["ssm:GetParameter"]
    resources = [aws_ssm_parameter.groq_api_key.arn, aws_ssm_parameter.google_client_secret.arn]
  }

  statement {
    actions   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"]
    resources = [module.sendoff.ai_integrations_table_arn]
  }

  statement {
    actions   = ["kms:Encrypt", "kms:Decrypt"]
    resources = [module.sendoff.ai_tokens_key_arn]
  }
}

resource "aws_iam_role_policy" "ai_api" {
  name   = "sendoff-ai-api"
  role   = aws_iam_role.ai_api.id
  policy = data.aws_iam_policy_document.ai_api.json
}

resource "aws_lambda_function" "ai_api" {
  function_name = "sendoff-ai-api"
  role          = aws_iam_role.ai_api.arn
  package_type  = "Image"
  image_uri     = "${aws_ecr_repository.ai.repository_url}@${data.aws_ecr_image.ai.image_digest}"
  architectures = ["arm64"] # the image is built for arm64 in CI, like the Node functions
  memory_size   = 512       # Python and its libraries; more memory also means more CPU for cold starts
  timeout       = 29        # API Gateway gives up after 30 s

  # The image's default command. Other AI functions (the Gmail sync) will run the same image with their own.
  image_config {
    command = ["sendoff_ai.lambda_api.handler"]
  }

  environment {
    variables = {
      ENV                   = "production"
      AUTH_MODE             = "cognito"
      COGNITO_USER_POOL_ID  = module.sendoff.user_pool_id
      COGNITO_CLIENT_ID     = module.sendoff.user_pool_client_id
      CORS_ORIGINS          = join(",", local.cors_origins)
      LLM_PROVIDER          = "groq"
      LLM_API_KEY_PARAMETER = aws_ssm_parameter.groq_api_key.name

      GOOGLE_CLIENT_ID               = var.google_client_id
      GOOGLE_CLIENT_SECRET_PARAMETER = aws_ssm_parameter.google_client_secret.name
      GMAIL_CALLBACK_URL             = "https://${local.api_host}/ai/gmail/callback"
      APP_URL                        = "https://${local.domain}"
      INTEGRATIONS_TABLE_NAME        = module.sendoff.ai_integrations_table_name
      TOKENS_KEY_ID                  = module.sendoff.ai_tokens_key_alias
    }
  }

  depends_on = [aws_cloudwatch_log_group.ai_api]
}

# Every /ai/... request goes to the AI function; everything else still reaches the Node API through
# $default.
resource "aws_apigatewayv2_integration" "ai_api" {
  api_id                 = aws_apigatewayv2_api.api.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.ai_api.invoke_arn
  payload_format_version = "2.0"
}

# The gateway checks the Cognito access token before the function runs, so a request without a valid one
# is refused for free: no invocation, no cold start. The service still checks it too, and reads the user from it.
# Access tokens carry the app client in `client_id` rather than `aud`; the gateway accepts either.
resource "aws_apigatewayv2_authorizer" "cognito" {
  api_id           = aws_apigatewayv2_api.api.id
  name             = "cognito"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]

  jwt_configuration {
    # A pool id starts with its region, e.g. eu-north-1_AbC123.
    issuer   = "https://cognito-idp.${split("_", module.sendoff.user_pool_id)[0]}.amazonaws.com/${module.sendoff.user_pool_id}"
    audience = [module.sendoff.user_pool_client_id]
  }
}

resource "aws_apigatewayv2_route" "ai" {
  api_id             = aws_apigatewayv2_api.api.id
  route_key          = "ANY /ai/{proxy+}"
  target             = "integrations/${aws_apigatewayv2_integration.ai_api.id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.cognito.id
}

# Routes that skip the token check. A route for one method or an exact path wins over the one above.
# Browsers send CORS preflights without the token, so OPTIONS must reach the service, which answers them.
resource "aws_apigatewayv2_route" "ai_preflight" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "OPTIONS /ai/{proxy+}"
  target    = "integrations/${aws_apigatewayv2_integration.ai_api.id}"
}

resource "aws_apigatewayv2_route" "ai_health" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "GET /ai/health"
  target    = "integrations/${aws_apigatewayv2_integration.ai_api.id}"
}

# Google sends the browser here after the user allows Gmail access, and that request can't carry our token.
# The service checks the single-use `state` it handed out instead.
resource "aws_apigatewayv2_route" "ai_gmail_callback" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "GET /ai/gmail/callback"
  target    = "integrations/${aws_apigatewayv2_integration.ai_api.id}"
}

resource "aws_lambda_permission" "ai_api_gateway" {
  statement_id  = "AllowApiGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.ai_api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.api.execution_arn}/*/*"
}
