#!/usr/bin/env bash
# Builds the frontend against the deployed AWS stack and publishes it to S3 + CloudFront.
# Run from anywhere: AWS_PROFILE=sendoff ./scripts/deploy-frontend.sh
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tf() { terraform -chdir="$root/terraform/aws" output -raw "$1"; }

bucket="$(tf frontend_bucket)"
distribution="$(tf frontend_distribution_id)"

# Vite bakes VITE_* values into the bundle at build time. Environment variables win over
# .env files; VITE_DEV_USER_ID is blanked so the dev-only header never ships.
cd "$root/frontend"
VITE_API_URL="$(tf api_url)" \
VITE_COGNITO_DOMAIN="$(tf hosted_ui_domain)" \
VITE_COGNITO_CLIENT_ID="$(tf user_pool_client_id)" \
VITE_DEV_USER_ID="" \
  npm run build

# Hashed files under assets/ never change, so browsers may cache them for a year.
aws s3 sync dist "s3://$bucket" --delete --exclude index.html \
  --cache-control "public,max-age=31536000,immutable"
# index.html names the current hashed files, so it must always be re-checked.
aws s3 cp dist/index.html "s3://$bucket/index.html" \
  --cache-control "no-cache" --content-type "text/html"

# CloudFront may still hold the old index.html at the edges.
aws cloudfront create-invalidation --distribution-id "$distribution" --paths "/index.html" >/dev/null

echo "Deployed: $(tf frontend_url)"
