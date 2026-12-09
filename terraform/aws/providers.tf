terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }

  # State lives in S3 so it survives a lost laptop and can be shared.
  # use_lockfile stops two runs from writing it at the same time.
  backend "s3" {
    bucket       = "sendoff-tfstate-118697848619"
    key          = "sendoff/terraform.tfstate"
    region       = "eu-north-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = "eu-north-1"

  default_tags {
    tags = {
      Project = "sendoff"
    }
  }
}

provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"

  default_tags {
    tags = {
      Project = "sendoff"
    }
  }
}
