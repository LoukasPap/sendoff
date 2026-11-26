# Operator alerts: CloudWatch alarms and the kill switch publish here.
resource "aws_sns_topic" "alerts" {
  name = "sendoff-alerts"
}

resource "aws_sns_topic_subscription" "alerts_email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# A message in the DLQ means an event failed 3 times and was never recorded.
resource "aws_cloudwatch_metric_alarm" "dlq_not_empty" {
  alarm_name          = "sendoff-dlq-not-empty"
  alarm_description   = "An application event failed 3 times and is in the dead-letter queue."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = module.sendoff.dlq_name }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  # No data (an idle queue) counts as fine, not as unknown.
  treat_missing_data = "notBreaching"
  alarm_actions      = [aws_sns_topic.alerts.arn]
  ok_actions         = [aws_sns_topic.alerts.arn]
}

# Express turns crashes into 500s, so the gateway's 5xx count is where they show.
resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  alarm_name        = "sendoff-api-5xx"
  alarm_description = "The API returned 5 or more server errors in 5 minutes."
  namespace         = "AWS/ApiGateway"
  metric_name       = "5xx"
  dimensions = {
    ApiId = aws_apigatewayv2_api.api.id
    Stage = aws_apigatewayv2_stage.default.name
  }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 5
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
