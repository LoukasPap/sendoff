terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

variable "use_localstack" {
  type    = bool
  default = false
}

provider "aws" {
  region                      = "eu-central-1"
  access_key                  = var.use_localstack ? "test" : null
  secret_key                  = var.use_localstack ? "test" : null
  skip_credentials_validation = var.use_localstack
  skip_requesting_account_id  = var.use_localstack
  skip_metadata_api_check     = var.use_localstack

  dynamic "endpoints" {
    for_each = var.use_localstack ? [1] : []
    content {
      dynamodb   = "http://localstack:4566"
      sqs        = "http://localstack:4566"
      sns        = "http://localstack:4566"
      cognitoidp = "http://cognito:9229"
    }
  }
}
