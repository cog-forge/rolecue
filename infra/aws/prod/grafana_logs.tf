# Read-only identity for a Grafana that lives outside AWS (the CloudWatch data source), so prod logs and metrics can be
# browsed there instead of in the CloudWatch console. It can read the four app log groups and CloudWatch metrics and
# change nothing. The access key is created by hand with the CLI and pasted into Grafana, so no secret enters the state.

data "aws_iam_policy_document" "grafana_logs" {
  # Listing log groups cannot be limited to a resource.
  statement {
    sid       = "ListLogGroups"
    effect    = "Allow"
    actions   = ["logs:DescribeLogGroups"]
    resources = ["*"]
  }

  statement {
    sid    = "ReadAppLogs"
    effect = "Allow"
    actions = [
      "logs:DescribeLogStreams",
      "logs:FilterLogEvents",
      "logs:GetLogEvents",
      "logs:GetLogGroupFields",
      "logs:StartQuery",
    ]
    resources = flatten([
      for g in aws_cloudwatch_log_group.app : [g.arn, "${g.arn}:*"]
    ])
  }

  # Logs Insights results and cancellation are addressed by query id, not by log group.
  statement {
    sid       = "InsightsQueries"
    effect    = "Allow"
    actions   = ["logs:GetQueryResults", "logs:StopQuery", "logs:GetLogRecord"]
    resources = ["*"]
  }

  statement {
    sid    = "ReadMetrics"
    effect = "Allow"
    actions = [
      "cloudwatch:DescribeAlarms",
      "cloudwatch:GetMetricData",
      "cloudwatch:GetMetricStatistics",
      "cloudwatch:ListMetrics",
    ]
    resources = ["*"]
  }
}

resource "aws_iam_user" "grafana_logs" {
  name = "${local.name}-grafana-logs"

  tags = { Name = "${local.name}-grafana-logs" }
}

resource "aws_iam_user_policy" "grafana_logs" {
  name   = "read-logs-and-metrics"
  user   = aws_iam_user.grafana_logs.name
  policy = data.aws_iam_policy_document.grafana_logs.json
}
