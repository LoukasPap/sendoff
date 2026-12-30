# Handoff: put the API on api.sendoff.online

For the backend and infra session. This is step 0 of Phase 2 (Gmail): it has to land before any Gmail code.

## Why

Gmail's connect flow redirects back to our callback, and that address is registered in the Google console. Google's verification also wants every redirect address on a domain we can prove we own. If we build Gmail on the API Gateway address and move later, the address changes in Google, Terraform and the frontend all over again.

The Gmail callback will be `https://api.sendoff.online/ai/gmail/callback`.

## Where things stand

Done in PRs #19 and #20:
- Route 53 has the `sendoff.online` zone (`terraform/aws/dns.tf`).
- CloudFront serves `sendoff.online` and `www.sendoff.online` with an ACM certificate in us-east-1, checked through Route 53.
- CORS (`local.cors_origins` in `terraform/aws/lambda.tf`, also used by `ai.tf`) and Cognito's callback and sign-out URLs (`terraform/aws/main.tf`) include the domain. The cloudfront.net address still works.

Still on AWS's default address:
- The HTTP API `aws_apigatewayv2_api.api` (`terraform/aws/api-gateway.tf`) is on `…execute-api.eu-north-1.amazonaws.com`. It carries both the Node routes and `/ai/*` (`ai.tf`).
- `output "api_url"` returns `api_endpoint`. `scripts/deploy-frontend.sh` builds the frontend with `VITE_API_URL="$(tf api_url)"`. `frontend/src/api/autofill.ts` falls back to `VITE_API_URL` too.

## Task 1 (do now): API custom domain

All in Terraform, `terraform/aws`. Follow the pattern already in `dns.tf`.

1. **Certificate:** `aws_acm_certificate` for `api.sendoff.online`, DNS validation, **in eu-north-1**, using the default provider, not `us_east_1`. A regional API Gateway domain needs a certificate in its own region. Add the validation records in `aws_route53_zone.site` and an `aws_acm_certificate_validation`.
2. **Domain:** `aws_apigatewayv2_domain_name` for `api.sendoff.online`, with `endpoint_type = "REGIONAL"`, `security_policy = "TLS_1_2"`, and the validated certificate's ARN.
3. **Mapping:** `aws_apigatewayv2_api_mapping` of the domain to `aws_apigatewayv2_api.api` and `aws_apigatewayv2_stage.default`, with no path prefix, so the paths stay the same: `/applications…`, `/ai/…`.
4. **DNS:** `aws_route53_record` A and AAAA aliases for `api.sendoff.online`, pointing at the domain's `domain_name_configuration[0].target_domain_name` and `hosted_zone_id`.
5. **Output:** `api_url` becomes `https://api.sendoff.online`. Then the next frontend deploy uses it with no CI change. Keep the execute-api address reachable for now: don't set `disable_execute_api_endpoint`.

No change is needed to CORS, Cognito or the Lambdas. CORS checks the site's origin, which doesn't change.

Cost: the certificate and the custom domain are free; alias queries in Route 53 are free.

### Check when done

- `terraform plan` shows only the new resources plus the changed output.
- After apply:
  - `curl -s https://api.sendoff.online/ai/health` answers.
  - `curl -sI https://api.sendoff.online/applications` gives 401 without a token, not a DNS or TLS error.
- The execute-api address still answers.
- After the frontend deploy, the app on https://sendoff.online signs in, lists applications and runs Fill from link, and its requests go to `api.sendoff.online` (check the browser's network tab).

## Task 2 (later, before Google verification): sign-in domain

Cognito's sign-in pages are on `sendoff-118697848619.auth.eu-north-1.amazoncognito.com`, and Google's sign-in redirect points there. Once `gmail.send` is in the same Google project, verification will most likely ask us to prove we own every redirect domain. We can't prove that for amazoncognito.com. Check Google's current docs before doing this.

The fix, when it's time:
- a Cognito custom domain `auth.sendoff.online` (`aws_cognito_user_pool_domain` with a certificate in **us-east-1**, using the `aws.us_east_1` provider);
- a Route 53 alias to its CloudFront target;
- the `hosted_ui_domain` output switched to it (`deploy-frontend.sh` passes it as `VITE_COGNITO_DOMAIN`);
- `https://auth.sendoff.online/oauth2/idpresponse` added to the Google client's redirects in the Google console (a manual step for the owner).

Cognito requires the parent domain to have an A record; `sendoff.online` already has one.

Not needed for Gmail development or the unverified testing phase, so it's left out of Task 1.
