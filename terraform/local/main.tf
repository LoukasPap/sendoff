module "sendoff" {
  source = "../modules/sendoff"
}

output "queue_url" {
  value = module.sendoff.queue_url
}

output "dlq_url" {
  value = module.sendoff.dlq_url
}

output "topic_arn" {
  value = module.sendoff.topic_arn
}

output "user_pool_id" {
  value = module.sendoff.user_pool_id
}

output "user_pool_client_id" {
  value = module.sendoff.user_pool_client_id
}

output "activity_table_name" {
  value = module.sendoff.activity_table_name
}
