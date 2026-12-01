# Set these in your shell, never in a file:
#   export TF_VAR_google_client_id='...'
#   export TF_VAR_google_client_secret='...'

variable "google_client_id" {
  type = string
}

variable "google_client_secret" {
  type      = string
  sensitive = true
}

# Where alarms and the kill switch send email.
variable "alert_email" {
  type      = string
  sensitive = true
}
# The AI service's Groq API key (console.groq.com). Ephemeral: Terraform passes it to SSM without ever
# writing it to the state file. In CI it comes from the GROQ_API_KEY secret.
variable "groq_api_key" {
  type      = string
  sensitive = true
  ephemeral = true
}

# Bump to send a new groq_api_key to SSM. A write-only value isn't stored, so Terraform can't see it change.
variable "groq_api_key_version" {
  type    = number
  default = 1
}

# The AI image to deploy: CI passes the tag it just pushed (the commit). Left unset, a local apply keeps
# the most recently pushed image.
variable "ai_image_tag" {
  type    = string
  default = null
}
