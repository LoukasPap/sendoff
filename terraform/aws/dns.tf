resource "aws_route53_zone" "site" {
  name = "sendoff.online"
}

output "domain_nameservers" {
  description = "Enter these as the custom nameservers at GoDaddy."
  value       = aws_route53_zone.site.name_servers
}
