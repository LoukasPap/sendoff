module "sendoff" {
  source = "../modules/sendoff"
}

output "queue_url" {
  value = module.sendoff.queue_url
}

output "dlq_url" {
  value = module.sendoff.dlq_url
}

output "event_bus_name" {
  value = module.sendoff.event_bus_name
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
