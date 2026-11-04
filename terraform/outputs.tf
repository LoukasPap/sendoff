output "queue_url" {
  value = aws_sqs_queue.send.url
}

output "topic_arn" {
  value = aws_sns_topic.send.arn
}

output "user_pool_id" {
  value = aws_cognito_user_pool.main.id
}

output "user_pool_client_id" {
  value = aws_cognito_user_pool_client.web.id
}
