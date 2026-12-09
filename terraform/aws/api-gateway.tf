# The public front door: an HTTP API that hands every request to the API function.
resource "aws_apigatewayv2_api" "api" {
  name          = "sendoff"
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_integration" "api" {
  api_id                 = aws_apigatewayv2_api.api.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.api.invoke_arn
  payload_format_version = "2.0"
}

# $default catches every method and path, so Express does the routing.
resource "aws_apigatewayv2_route" "default" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.api.id
  name        = "$default"
  auto_deploy = true

  # Caps the request rate, so a flood can't run up Lambda and DynamoDB costs.
  default_route_settings {
    throttling_rate_limit  = 10 # requests per second
    throttling_burst_limit = 20
  }
}

# Without this, the gateway is refused when it tries to call the function.
resource "aws_lambda_permission" "api_gateway" {
  statement_id  = "AllowApiGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.api.execution_arn}/*/*"
}

output "api_url" {
  description = "The API's address on the site's domain; the frontend is built with it."
  value       = "https://${local.api_host}"

  # Only hand it out once the mapping and DNS record exist.
  depends_on = [
    aws_apigatewayv2_api_mapping.api,
    aws_route53_record.api_a,
    aws_route53_record.api_aaaa,
  ]
}

output "api_execute_url" {
  description = "AWS's own address for the API; still works next to the custom domain."
  value       = aws_apigatewayv2_api.api.api_endpoint
}