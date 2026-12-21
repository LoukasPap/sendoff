terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

# Everything here points at LocalStack and the local Cognito emulator.
# State stays in a local file; LocalStack is wiped on restart anyway.
provider "aws" {
  region                      = "eu-central-1"
  access_key                  = "test"
  secret_key                  = "test"
  skip_credentials_validation = true
  skip_requesting_account_id  = true
  skip_metadata_api_check     = true

  endpoints {
    dynamodb   = "http://localstack:4566"
    sqs        = "http://localstack:4566"
    events     = "http://localstack:4566"
    kms        = "http://localstack:4566"
    cognitoidp = "http://cognito:9229"
  }
}
