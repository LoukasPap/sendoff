output "queue_url" {
  value = aws_sqs_queue.events.url
}

output "dlq_url" {
  value = aws_sqs_queue.events_dlq.url
}

output "applications_stream_arn" { value = aws_dynamodb_table.applications.stream_arn }
output "event_bus_name" { value = aws_cloudwatch_event_bus.main.name }
output "event_bus_arn" { value = aws_cloudwatch_event_bus.main.arn }
output "dlq_arn" { value = aws_sqs_queue.events_dlq.arn }

output "user_pool_id" {
  value = aws_cognito_user_pool.main.id
}

output "user_pool_client_id" {
  value = aws_cognito_user_pool_client.web.id
}

output "hosted_ui_domain" {
  value = var.hosted_ui_domain_prefix == null ? null : "${var.hosted_ui_domain_prefix}.auth.${data.aws_region.current.name}.amazoncognito.com"
}

output "activity_table_name" {
  value = aws_dynamodb_table.application_activity.name
}

output "applications_table_name" {
  value = aws_dynamodb_table.applications.name
}

output "applications_table_arn" {
  value = aws_dynamodb_table.applications.arn
}

output "activity_table_arn" {
  value = aws_dynamodb_table.application_activity.arn
}

output "settings_table_name" {
  value = aws_dynamodb_table.user_settings.name
}

output "settings_table_arn" {
  value = aws_dynamodb_table.user_settings.arn
}

output "queue_arn" {
  value = aws_sqs_queue.events.arn
}

output "dlq_name" {
  value = aws_sqs_queue.events_dlq.name
}

output "ai_integrations_table_name" {
  value = aws_dynamodb_table.ai_integrations.name
}

output "ai_integrations_table_arn" {
  value = aws_dynamodb_table.ai_integrations.arn
}

output "ai_tokens_key_arn" {
  value = aws_kms_key.ai_tokens.arn
}

output "ai_tokens_key_alias" {
  value = aws_kms_alias.ai_tokens.name
}
