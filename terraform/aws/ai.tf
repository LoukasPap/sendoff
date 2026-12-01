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

# Only its own key for now. Table access is added with the features that need it, and it stays read-only:
# the Node API is the only writer of the applications table.
data "aws_iam_policy_document" "ai_api" {
  statement {
    # Decrypting with the account's default aws/ssm key needs no KMS permission when it goes through SSM.
    actions   = ["ssm:GetParameter"]
    resources = [aws_ssm_parameter.groq_api_key.arn]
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
    }
  }

  depends_on = [aws_cloudwatch_log_group.ai_api]
}
