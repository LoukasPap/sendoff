variable "hosted_ui_domain_prefix" {
  description = "Prefix of the Cognito hosted sign-in domain (<prefix>.auth.<region>.amazoncognito.com). Must be unique in the region. Null skips the domain, e.g. for the local emulator."
  type        = string
  default     = null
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
