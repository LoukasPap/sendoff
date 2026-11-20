output "queue_url" {
  value = aws_sqs_queue.events.url
}

output "dlq_url" {
  value = aws_sqs_queue.events_dlq.url
}

output "topic_arn" {
  value = aws_sns_topic.events.arn
}

output "user_pool_id" {
  value = aws_cognito_user_pool.main.id
}

output "user_pool_client_id" {
  value = aws_cognito_user_pool_client.web.id
}

output "activity_table_name" {
  value = aws_dynamodb_table.application_activity.name
}