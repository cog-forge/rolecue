# Plain (non-secret) container configuration: class C of docs/superpowers/plans/2026-11-27-prod-env-inventory.md,
# one map per service. Values that Terraform already knows come from resources and locals; the rest are public
# identifiers (OAuth client IDs, Resend template IDs, an account ID) copied from the owner's local env files.
# Class S/G secrets never appear here: they are injected from SSM (see the *_secrets maps below).
#
# Every value is a string, and no name appears both here and in the same service's secrets map.

locals {
  ssm_parameter_arn_prefix = "arn:aws:ssm:${var.region}:${local.account_id}:parameter${local.ssm_prefix}"

  cookie_prefix = "rolecue-prod" # must be identical in api and auth; differs from staging's so cookies on dorriss.com do not collide

  # The api and auth must see the real client IP in X-Forwarded-For, not the ALB's or a Cloudflare edge's: trust the VPC
  # (ALB to task) and Cloudflare's IPv4 ranges (the ALB is IPv4-only, so edges reach it over IPv4). Comma separated, no
  # spaces. Without it auth sees a two-entry chain, resolves no IP and rate limits every visitor in one shared bucket.
  # Sorted so the value only changes when Cloudflare publishes new ranges.
  trusted_proxies = join(",", concat([local.vpc_cidr], sort(tolist(data.cloudflare_ip_ranges.main.ipv4_cidrs))))

  s3_endpoint = "https://s3.${var.region}.amazonaws.com"

  azure_foundry_enabled = trimspace(var.azure_foundry_endpoint) != ""
  azure_foundry_config = local.azure_foundry_enabled ? {
    AZURE_FOUNDRY_ENDPOINT    = var.azure_foundry_endpoint
    AI_JD_EXTRACTION_PROVIDER = "azure_foundry"
    AI_JD_EXTRACTION_MODEL    = "gpt-5.4-mini"
    AI_JD_EXTRACTION_FALLBACK = "groq,cloudflare,gemini"
    AI_QUESTION_BANK_PROVIDER = "azure_foundry"
    AI_QUESTION_BANK_MODEL    = "gpt-5.4-mini"
    AI_QUESTION_BANK_FALLBACK = "groq,cloudflare,gemini"
    AI_EVALUATION_PROVIDER    = "azure_foundry"
    AI_EVALUATION_MODEL       = "gpt-5.4"
    AI_EVALUATION_FALLBACK    = "groq,cloudflare,gemini"
    # Reverse questions (KAN-416): grounded answers and the knowledge base's embeddings, same Foundry resource.
    AI_REVERSE_ANSWER_PROVIDER = "azure_foundry"
    AI_REVERSE_ANSWER_MODEL    = "gpt-5.4-mini"
    AI_REVERSE_ANSWER_FALLBACK = "groq,cloudflare,gemini"
    AI_EMBEDDING_MODEL         = "text-embedding-3-small"
  } : {}
}

locals {
  # The Recruiter's AI video analysis (api/docs/video-analysis.md). The analyzer ID and API version are the code's
  # defaults; only the endpoint is environment-specific, and the key is a secret.
  azure_cu_enabled = trimspace(var.azure_cu_endpoint) != ""
  azure_cu_config  = local.azure_cu_enabled ? { AZURE_CU_ENDPOINT = var.azure_cu_endpoint } : {}
}

locals {
  app_config_api = {
    APP_ENVIRONMENT        = "production"
    APP_DEBUG              = "false"
    APP_VERSION            = var.image_tag
    SERVER_HOST            = "0.0.0.0"
    SERVER_PORT            = "8080"
    SERVER_TRUSTED_PROXIES = local.trusted_proxies
    LOGGER_LEVEL           = "info"
    LOGGER_FORMAT          = "json"

    DATABASE_REQUIRE_TLS = "true" # the URL carries sslmode=verify-full and the RDS CA bundle path

    AUTH_UPSTREAM_URL         = "http://auth:3001" # Service Connect alias
    AUTH_BASE_URL             = local.app_url
    BETTER_AUTH_URL           = local.app_url # legacy fallback for AUTH_UPSTREAM_URL; ignored while that is set
    AUTH_SECURE_COOKIES       = "true"
    AUTH_SESSION_TIMEOUT      = "5s"
    BETTER_AUTH_COOKIE_PREFIX = local.cookie_prefix
    BETTER_AUTH_COOKIE_DOMAIN = local.zone_name

    CORS_ALLOW_ORIGINS     = local.app_url
    CORS_ALLOW_CREDENTIALS = "true"

    # No S3 access keys: the SDK falls back to the task role.
    S3_ENDPOINT = local.s3_endpoint
    S3_REGION   = var.region
    S3_BUCKET   = aws_s3_bucket.media.bucket

    LLM_PROVIDER          = "gemini"
    LLM_MODEL             = "gemini-3.1-flash-lite"
    LLM_TIMEOUT           = "30s"
    LLM_MAX_RETRIES       = "1"
    QUESTION_BANK_SIZE    = "30"
    CLOUDFLARE_ACCOUNT_ID = "e6aae3d74fae13575fc315a477a57add" # an identifier, not a credential

    INTERVIEW_QUESTION_LIMIT = "4" # most core questions one session asks (api default is 8)

    AI_JD_EXTRACTION_PROVIDER    = "groq"
    AI_JD_EXTRACTION_MODEL       = "openai/gpt-oss-120b"
    AI_JD_EXTRACTION_TIMEOUT     = "30s"
    AI_JD_EXTRACTION_MAX_RETRIES = "0"
    AI_JD_EXTRACTION_FALLBACK    = "cloudflare,gemini"

    AI_QUESTION_BANK_PROVIDER    = "groq"
    AI_QUESTION_BANK_MODEL       = "openai/gpt-oss-120b"
    AI_QUESTION_BANK_TIMEOUT     = "90s"
    AI_QUESTION_BANK_MAX_RETRIES = "0"
    AI_QUESTION_BANK_FALLBACK    = "cloudflare,gemini"

    AI_FOLLOW_UP_PROVIDER    = "groq"
    AI_FOLLOW_UP_MODEL       = "openai/gpt-oss-20b"
    AI_FOLLOW_UP_TIMEOUT     = "5s"
    AI_FOLLOW_UP_MAX_RETRIES = "0"
    AI_FOLLOW_UP_FALLBACK    = "gemini,cloudflare"

    AI_EVALUATION_PROVIDER    = "groq"
    AI_EVALUATION_MODEL       = "openai/gpt-oss-120b"
    AI_EVALUATION_TIMEOUT     = "30s"
    AI_EVALUATION_MAX_RETRIES = "0"
    AI_EVALUATION_FALLBACK    = "cloudflare,gemini"

    # Reverse questions at the end of a session (KAN-416). 0 until the frontend that knows kind "reverse" is live.
    INTERVIEW_REVERSE_QUESTION_LIMIT = var.reverse_question_limit

    # Weak core questions in a row before an early stop. The deploy workflow overrides it from vars.INTERVIEW_EARLY_STOP_RUN.
    INTERVIEW_EARLY_STOP_RUN = var.early_stop_run

    AI_FOLLOW_UP_DECISION_PROVIDER  = "clef"
    AI_FOLLOW_UP_DECISION_MODEL     = "clef-flash"
    AI_FOLLOW_UP_DECISION_THRESHOLD = "0.5"

    # Recruiter "Decide with AI": Clef decides hire or not, the AI_EVALUATION route above writes the reasons. Uses the
    # CLOUDFLARE_* credentials. Leave AI_HIRING_DECISION_PROVIDER out to turn the button off.
    AI_HIRING_DECISION_PROVIDER  = "clef"
    AI_HIRING_DECISION_MODEL     = "clef"
    AI_HIRING_DECISION_THRESHOLD = "0.5"
    AI_HIRING_DECISION_TIMEOUT   = "8s"

    INTERVIEW_STT_PROVIDER  = "azure"
    INTERVIEW_STT_TIMEOUT   = "30s"
    AZURE_SPEECH_REGION     = "koreacentral"
    TTS_TIMEOUT             = "10s"
    TTS_SYNC_LOCALES        = "en"
    EVALUATION_WEIGHT_TOTAL = "100"

    AVATAR_CONVERSION_ENABLED   = "true"
    AVATAR_BLENDER_BINARY       = "/opt/blender/blender"
    AVATAR_CONVERSION_TIMEOUT   = "120s"
    AVATAR_MAX_INPUT_BYTES      = "52428800"
    AVATAR_MAX_OUTPUT_BYTES     = "104857600"
    AVATAR_VRM_COMMERCIAL_USAGE = "personalNonProfit"
    AVATAR_VRM_LICENSE_URL      = "https://docs.google.com/document/d/e/2PACX-1vT5_TR6-MNs29LqI-LLKHvIKHVE0iluuapOpHODGRVDaqyfuCsEgaiE3ZIliI1-FN_-9rxJZ3iVo_jJ/pub"

    EMAIL_PROVIDER                                   = "resend"
    EMAIL_FROM                                       = "RoleCue <no-reply@auth.dorriss.com>"
    EMAIL_MODERATION_APPROVED_TEMPLATE_ID            = "bbf465bb-664e-4fcf-8847-2825a9a28484"
    EMAIL_MODERATION_REJECTED_TEMPLATE_ID            = "75b1bee9-26f4-4e26-a6f0-136ae5aa8fef"
    EMAIL_APPLICATION_SUBMITTED_TEMPLATE_ID          = "5940215a-f7e9-4c53-b869-0d10e17022a2"
    EMAIL_APPLICATION_NEW_APPLICATION_TEMPLATE_ID    = "d2712866-6556-4738-9950-8692857d6995"
    EMAIL_APPLICATION_CV_REJECTED_TEMPLATE_ID        = "981f3fdb-9a85-4d9f-beb6-d903a1a27014"
    EMAIL_APPLICATION_CV_APPROVED_TEMPLATE_ID        = "02a55a76-bac3-4963-9ec9-fc7840948a19"
    EMAIL_APPLICATION_DECISION_APPROVED_TEMPLATE_ID  = "a81e74aa-9269-49c2-8b59-7cf2af5514f3"
    EMAIL_APPLICATION_DECISION_REJECTED_TEMPLATE_ID  = "04e88a07-3492-41aa-a3bb-fbb9cddf4e37"
    EMAIL_APPLICATION_AUTO_REJECTED_TEMPLATE_ID      = "1c726b7c-774e-484a-aeb1-ecd87dc04105"
    EMAIL_APPLICATION_INTAKE_CLOSED_TEMPLATE_ID      = "554e885d-7e61-44cf-8e17-b4a9db11d722"
    EMAIL_APPLICATION_INTERVIEWED_TEMPLATE_ID        = "ad1322d1-b465-4703-bdae-96026d794166"
    EMAIL_APPLICATION_INTERVIEW_REMINDER_TEMPLATE_ID = "db0ab145-a730-4eaf-b8da-6e6f2d4b0a15"
    EMAIL_POSTING_CLOSED_TEMPLATE_ID                 = "96226e76-6a97-4926-a897-ea5984a08e04"
    EMAIL_POSTING_SUBMITTED_TEMPLATE_ID              = "d2a29685-2eb1-4ddb-bdc9-f9e5a73d9f80"
    EMAIL_WALLET_DEPOSIT_SUCCEEDED_TEMPLATE_ID       = "381b9932-95ea-409e-8559-0e4d8f76bc1e"
    EMAIL_WALLET_DEPOSIT_FAILED_TEMPLATE_ID          = "eeed27f9-1cb3-4830-8922-ea8beba87413"
    EMAIL_WALLET_DEPOSIT_CANCELLED_TEMPLATE_ID       = "9b1b1a02-2c48-4233-ace9-f0722f4b3d44"
    EMAIL_MARKETPLACE_LISTING_APPROVED_TEMPLATE_ID   = "21008296-bec9-4fc8-bee1-6e8c7327e9c7"
    EMAIL_MARKETPLACE_LISTING_REJECTED_TEMPLATE_ID   = "5a5fb5a9-f52c-433a-bfa6-4d65336a003c"
    EMAIL_MARKETPLACE_LISTING_SUSPENDED_TEMPLATE_ID  = "e1aa105e-efa0-4f5e-90ee-1cf88f9c54ca"
    EMAIL_MARKETPLACE_LISTING_DELISTED_TEMPLATE_ID   = "6c122a3e-11ec-494e-ba61-3ec557b314b9"
    EMAIL_MARKETPLACE_PURCHASE_RECEIPT_TEMPLATE_ID   = "1c3f40ba-19e7-4f6b-a352-2b04983a902f"
    EMAIL_MARKETPLACE_PURCHASE_SOLD_TEMPLATE_ID      = "e4b931fe-3018-4107-9d9a-9569dd72933f"
  }

  app_config_auth = {
    NODE_ENV                  = "production"
    HOST                      = "0.0.0.0"
    PORT                      = "3001"
    APP_URL                   = local.app_url
    AUTH_BASE_URL             = local.app_url
    BETTER_AUTH_COOKIE_PREFIX = local.cookie_prefix
    BETTER_AUTH_COOKIE_DOMAIN = local.zone_name
    AUTH_SESSION_MAX_AGE_DAYS = "14"
    AUTH_TRUSTED_PROXIES      = local.trusted_proxies

    # OAuth client IDs are public identifiers; the secrets are in SSM.
    GOOGLE_CLIENT_ID   = "575924259933-kha72i5h8rqe6vq128t855j1igbbck30.apps.googleusercontent.com"
    GITHUB_CLIENT_ID   = "Ov23li208S57Ni73Y4XF"
    FACEBOOK_CLIENT_ID = "3250440628481851"

    RESEND_FROM_EMAIL                   = "RoleCue <no-reply@auth.dorriss.com>"
    RESEND_VERIFY_EMAIL_TEMPLATE_ID     = "8dff9e5f-8ef9-4e40-9c74-a680d6668e05"
    RESEND_RESET_PASSWORD_TEMPLATE_ID   = "e1fa5248-0bb9-4843-a2da-dd4cf98b9f77" # gitleaks:allow (Resend template id, not a credential)
    RESEND_ACCOUNT_LOCKED_TEMPLATE_ID   = "3667a438-9b17-4696-8b07-d36e382fffe2"
    RESEND_ACCOUNT_UNLOCKED_TEMPLATE_ID = "b7757145-fc97-4153-b926-c904af1edfdd"
  }

  # NEXT_PUBLIC_* values are build arguments of the image (class B), not runtime config.
  app_config_frontend = {
    NODE_ENV              = "production"
    HOSTNAME              = "0.0.0.0"
    PORT                  = "3000"
    AUTH_SOCIAL_PROVIDERS = "google,github,facebook"
    CSP_ENFORCE           = "false" # report-only until the go-live smoke test shows no violations (Task 10)
  }

  # migrate takes everything from its database URL.
  app_config_migrate = {}

  app_config = {
    api      = merge(local.app_config_api, local.azure_foundry_config, local.azure_cu_config)
    auth     = local.app_config_auth
    frontend = local.app_config_frontend
    migrate  = local.app_config_migrate
  }
}

# Container variable name => SSM parameter name under /rolecue/prod. RDS_MASTER_PASSWORD and APP_DB_PASSWORD are
# deliberately absent: they only feed the database URLs (and RDS), never a container.
locals {
  app_secrets_api = {
    DATABASE_URL               = "DATABASE_URL_APP"
    ADMIN_AUTH_INTERNAL_SECRET = "ADMIN_AUTH_INTERNAL_SECRET"
    PAYOS_CLIENT_ID            = "PAYOS_CLIENT_ID"
    PAYOS_API_KEY              = "PAYOS_API_KEY"
    PAYOS_CHECKSUM_KEY         = "PAYOS_CHECKSUM_KEY"
    LLM_API_KEY                = "LLM_API_KEY"
    GROQ_API_KEY               = "GROQ_API_KEY"
    OPENROUTER_API_KEY         = "OPENROUTER_API_KEY"
    AWS_BEARER_TOKEN_BEDROCK   = "AWS_BEARER_TOKEN_BEDROCK"
    CLOUDFLARE_AI_API_TOKEN    = "CLOUDFLARE_AI_API_TOKEN"
    AZURE_SPEECH_KEY           = "AZURE_SPEECH_KEY"
    RESEND_API_KEY             = "RESEND_API_KEY"
  }

  app_secrets_auth = {
    BETTER_AUTH_DATABASE_URL   = "DATABASE_URL_APP"
    BETTER_AUTH_SECRET         = "BETTER_AUTH_SECRET"
    ADMIN_AUTH_INTERNAL_SECRET = "ADMIN_AUTH_INTERNAL_SECRET"
    GOOGLE_CLIENT_SECRET       = "GOOGLE_CLIENT_SECRET"
    GITHUB_CLIENT_SECRET       = "GITHUB_CLIENT_SECRET"
    FACEBOOK_CLIENT_SECRET     = "FACEBOOK_CLIENT_SECRET"
    RESEND_API_KEY             = "RESEND_API_KEY"
    SUPPORT_EMAIL              = "SUPPORT_EMAIL" # the owner's address; the repo is public, so it lives in SOPS
  }

  app_secrets_migrate = {
    DATABASE_URL = "DATABASE_URL_MIGRATE" # master user: DDL rights
  }

  app_secrets = {
    api = merge(
      local.app_secrets_api,
      local.azure_foundry_enabled ? { AZURE_FOUNDRY_API_KEY = "AZURE_FOUNDRY_API_KEY" } : {},
      local.azure_cu_enabled ? { AZURE_CU_API_KEY = "AZURE_CU_API_KEY" } : {},
    )
    auth     = local.app_secrets_auth
    frontend = {}
    migrate  = local.app_secrets_migrate
  }
}
