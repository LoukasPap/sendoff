variable "hosted_ui_domain_prefix" {
  description = "Prefix of the Cognito hosted sign-in domain (<prefix>.auth.<region>.amazoncognito.com). Must be unique in the region. Null skips the domain, e.g. for the local emulator."
  type        = string
  default     = null
}

variable "google_client_id" {
  description = "Client id of the Google OAuth client. Null skips Google sign-in."
  type        = string
  default     = null
}

variable "google_client_secret" {
  description = "Client secret of the Google OAuth client."
  type        = string
  default     = null
  sensitive   = true
}

variable "callback_urls" {
  description = "URLs Cognito may send the browser back to after sign-in."
  type        = list(string)
  default     = []
}

variable "logout_urls" {
  description = "URLs Cognito may send the browser back to after sign-out."
  type        = list(string)
  default     = []
}
