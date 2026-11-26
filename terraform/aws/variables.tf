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