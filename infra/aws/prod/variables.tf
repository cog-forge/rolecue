variable "region" {
  description = "Only region the account's SCP allows for RoleCue resources."
  type        = string
  default     = "ap-southeast-1"
}

variable "account_id" {
  description = "Guards against applying with credentials for another account."
  type        = string
  default     = "399643456405"
}

variable "awake" {
  description = "false puts the stack to sleep: the NAT instance is stopped here, and later tasks scale ECS to 0 and remove the ALB and DNS. RDS is stopped by scripts/prod/sleep.sh."
  type        = bool
  default     = true
}

variable "go_live" {
  description = "true publishes the proxied Cloudflare CNAMEs for rolecue and rolecue-api (and only takes effect while awake). Stays false until the smoke tests through the ALB DNS name pass (plan Task 10)."
  type        = bool
  default     = false
}

variable "run_services" {
  description = "false keeps the three ECS services at desired_count 0. No images exist in ECR before the first deploy workflow run, so Task 10 flips this to true after the first deploy."
  type        = bool
  default     = false
}

variable "image_tag" {
  description = "Tag of the images in the initial task definitions and the value of APP_VERSION. The deploy workflow registers new revisions with the git SHA; the services ignore task_definition changes, so this only matters until the first deploy."
  type        = string
  default     = "bootstrap"
}

variable "azure_foundry_endpoint" {
  description = "Azure OpenAI v1 base URL or full Responses endpoint. Set after provisioning AZURE_FOUNDRY_API_KEY in SSM to enable Azure on the JD, question bank, and evaluation routes. Empty selects the Groq chains."
  type        = string
  default     = ""
}

variable "azure_cu_endpoint" {
  description = "Azure Content Understanding resource URL (https://NAME.services.ai.azure.com) for the Recruiter's AI video analysis. Set after provisioning AZURE_CU_API_KEY in SSM (secrets.sops.env, then scripts/prod/sync-secrets.sh). Empty leaves the feature off. The repo is public, so it comes from TF_VAR_azure_cu_endpoint in infra/aws/prod/ops.sops.env."
  type        = string
  default     = ""
}

variable "reverse_question_limit" {
  description = "How many reverse questions a Candidate may ask at the end of an interview (KAN-416); 0 keeps the phase off. Raise to 2 after the frontend with the reverse-question room is deployed."
  type        = string
  default     = "0"
}

variable "early_stop_run" {
  description = "How many weak or off-focus core questions in a row end an interview as stopped_early (INTERVIEW_EARLY_STOP_RUN, 1 to 20). The deploy workflow overrides it with the GitHub Actions variable INTERVIEW_EARLY_STOP_RUN when that is set."
  type        = string
  default     = "3"
}

variable "alert_email" {
  description = "Receives the CloudWatch alarm emails (SNS) and the budget notifications. The repo is public, so there is no default: it comes from TF_VAR_alert_email in infra/aws/prod/ops.sops.env (exported by `sops exec-env`)."
  type        = string
  sensitive   = true
}
