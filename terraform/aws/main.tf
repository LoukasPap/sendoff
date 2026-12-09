module "sendoff" {
  source = "../modules/sendoff"

  hosted_ui_domain_prefix = "sendoff-118697848619"
  google_client_id        = var.google_client_id
  google_client_secret    = var.google_client_secret
  callback_urls = concat(
    [
      "http://localhost:5173/auth/callback",
      "https://${aws_cloudfront_distribution.frontend.domain_name}/auth/callback",
    ],
    [for host in local.site_hosts : "https://${host}/auth/callback"],
  )
  logout_urls = concat(
    [
      "http://localhost:5173/",
      "https://${aws_cloudfront_distribution.frontend.domain_name}/",
    ],
    [for host in local.site_hosts : "https://${host}/"],
  )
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

output "hosted_ui_domain" {
  value = module.sendoff.hosted_ui_domain
}

output "activity_table_name" {
  value = module.sendoff.activity_table_name
}
