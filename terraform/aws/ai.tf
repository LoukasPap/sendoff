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
