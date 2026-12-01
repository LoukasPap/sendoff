# Where the AI service's Lambda image lives (ai/Dockerfile). Lambda can only run images from ECR in its
# own account and region. CI pushes one image per deploy, tagged with the commit.
#
# Create it once before the first AI deploy, because the Lambda can't exist without an image:
#   terraform apply -target=aws_ecr_repository.ai -target=aws_ecr_lifecycle_policy.ai
resource "aws_ecr_repository" "ai" {
  name = "sendoff-ai"

  # A tag always means the same image, so a deploy can never be changed after the fact.
  image_tag_mutability = "IMMUTABLE"

  # Free basic scan of the OS packages on every push; findings show in the ECR console.
  image_scanning_configuration {
    scan_on_push = true
  }
}

# Storage is billed per GB-month: keep the last 5 images (enough to roll back), delete the rest.
resource "aws_ecr_lifecycle_policy" "ai" {
  repository = aws_ecr_repository.ai.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 5 images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 5
      }
      action = { type = "expire" }
    }]
  })
}

output "ai_repository_url" {
  value = aws_ecr_repository.ai.repository_url
}
