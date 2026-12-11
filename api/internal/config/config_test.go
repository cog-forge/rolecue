package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const minimalYAML = "app:\n  name: rolecue\n"

func validConfig() Config {
	return Config{
		App:  AppConfig{Environment: "development"},
		Auth: AuthConfig{URL: "http://localhost:3000", PublicURL: "http://localhost:3000", Timeout: 5 * time.Second, CookiePrefix: "rolecue"},
		PayOS: PayOSConfig{
			ClientID:    "test-client-id",
			APIKey:      "test-api-key",
			ChecksumKey: "test-checksum-key",
		},
	}
}

func writeConfig(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestQuestionBankSizeValidation(t *testing.T) {
	for _, tc := range []struct {
		name string
		size int
		ok   bool
	}{
		{"disabled", 0, true},
		{"team decision", 50, true},
		{"typical", 15, true},
		{"maximum", MaxQuestionBankSize, true},
		{"negative", -1, false},
		{"above maximum", MaxQuestionBankSize + 1, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg := validConfig()
			cfg.QuestionBank.Size = tc.size
			if err := cfg.Validate(); (err == nil) != tc.ok {
				t.Fatalf("Validate() = %v, want ok=%t", err, tc.ok)
			}
		})
	}
}

func TestQuestionBankSizeLoading(t *testing.T) {
	t.Setenv("PAYOS_CLIENT_ID", "test-client-id")
	t.Setenv("PAYOS_API_KEY", "test-api-key")
	t.Setenv("PAYOS_CHECKSUM_KEY", "test-checksum-key")

	t.Run("defaults to 20 questions", func(t *testing.T) {
		t.Setenv("QUESTION_BANK_SIZE", "")
		if err := os.Unsetenv("QUESTION_BANK_SIZE"); err != nil {
			t.Fatal(err)
		}
		cfg, err := Load(writeConfig(t, minimalYAML))
		if err != nil {
			t.Fatal(err)
		}
		if cfg.QuestionBank.Size != 20 {
			t.Fatalf("default size = %d, want 20", cfg.QuestionBank.Size)
		}
	})
	t.Run("environment overrides the file", func(t *testing.T) {
		t.Setenv("QUESTION_BANK_SIZE", "12")
		cfg, err := Load(writeConfig(t, "question_bank:\n  size: 5\n"))
		if err != nil {
			t.Fatal(err)
		}
		if cfg.QuestionBank.Size != 12 {
			t.Fatalf("size = %d, want 12 from QUESTION_BANK_SIZE", cfg.QuestionBank.Size)
		}
	})
	t.Run("file value is used without the environment", func(t *testing.T) {
		t.Setenv("QUESTION_BANK_SIZE", "") // registers cleanup; the project treats an empty variable as set
		if err := os.Unsetenv("QUESTION_BANK_SIZE"); err != nil {
			t.Fatal(err)
		}
		cfg, err := Load(writeConfig(t, "question_bank:\n  size: 5\n"))
		if err != nil {
			t.Fatal(err)
		}
		if cfg.QuestionBank.Size != 5 {
			t.Fatalf("size = %d, want 5 from the file", cfg.QuestionBank.Size)
		}
	})
	t.Run("invalid value fails loading", func(t *testing.T) {
		t.Setenv("QUESTION_BANK_SIZE", "500")
		if _, err := Load(writeConfig(t, minimalYAML)); err == nil {
			t.Fatal("expected the out-of-range size to fail config validation")
		}
	})
}

func TestPayOSConfigValidation(t *testing.T) {
	tests := []struct {
		name        string
		modify      func(c *Config)
		wantErr     bool
		errContains string
	}{
		{
			name:   "valid config",
			modify: func(c *Config) {},
		},
		{
			name: "missing client_id",
			modify: func(c *Config) {
				c.PayOS.ClientID = ""
			},
			wantErr:     true,
			errContains: "payos.client_id is required",
		},
		{
			name: "missing api_key",
			modify: func(c *Config) {
				c.PayOS.APIKey = ""
			},
			wantErr:     true,
			errContains: "payos.api_key is required",
		},
		{
			name: "missing checksum_key",
			modify: func(c *Config) {
				c.PayOS.ChecksumKey = "   "
			},
			wantErr:     true,
			errContains: "payos.checksum_key is required",
		},
		{
			name: "negative timeout",
			modify: func(c *Config) {
				c.PayOS.Timeout = -1 * time.Second
			},
			wantErr:     true,
			errContains: "payos.timeout must not be negative",
		},
		{
			name: "negative max_retries",
			modify: func(c *Config) {
				c.PayOS.MaxRetries = -1
			},
			wantErr:     true,
			errContains: "payos.max_retries must not be negative",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg := validConfig()
			tt.modify(&cfg)
			err := cfg.Validate()
			if tt.wantErr {
				if err == nil {
					t.Fatalf("expected error containing %q, got nil", tt.errContains)
				}
				if !strings.Contains(err.Error(), tt.errContains) {
					t.Fatalf("expected error containing %q, got %v", tt.errContains, err)
				}
			} else if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
		})
	}
}

func TestDefaultWriteTimeout(t *testing.T) {
	t.Setenv("PAYOS_CLIENT_ID", "test-client-id")
	t.Setenv("PAYOS_API_KEY", "test-api-key")
	t.Setenv("PAYOS_CHECKSUM_KEY", "test-checksum-key")
	cfg, err := Load(writeConfig(t, minimalYAML))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Server.WriteTimeout != 30*time.Second {
		t.Fatalf("write timeout = %v, want 30s", cfg.Server.WriteTimeout)
	}
}

func TestTTSConfig(t *testing.T) {
	t.Setenv("PAYOS_CLIENT_ID", "test-client-id")
	t.Setenv("PAYOS_API_KEY", "test-api-key")
	t.Setenv("PAYOS_CHECKSUM_KEY", "test-checksum-key")
	unset := func(names ...string) {
		for _, name := range names {
			t.Setenv(name, "")
			if err := os.Unsetenv(name); err != nil {
				t.Fatal(err)
			}
		}
	}

	t.Run("defaults keep en-US voices and start without credentials", func(t *testing.T) {
		unset("AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION", "TTS_TIMEOUT", "TTS_SYNC_LOCALES")
		cfg, err := Load(writeConfig(t, minimalYAML))
		if err != nil {
			t.Fatal(err)
		}
		if cfg.TTS.Key != "" || cfg.TTS.Region != "" || cfg.TTS.Timeout != 10*time.Second ||
			len(cfg.TTS.SyncLocales) != 1 || cfg.TTS.SyncLocales[0] != "en-US" {
			t.Fatalf("TTS defaults = %+v", cfg.TTS)
		}
	})
	t.Run("environment overrides", func(t *testing.T) {
		t.Setenv("AZURE_SPEECH_KEY", "k")
		t.Setenv("AZURE_SPEECH_REGION", "eastus")
		t.Setenv("TTS_TIMEOUT", "5s")
		t.Setenv("TTS_SYNC_LOCALES", "en,fr-FR")
		cfg, err := Load(writeConfig(t, minimalYAML))
		if err != nil {
			t.Fatal(err)
		}
		if cfg.TTS.Key != "k" || cfg.TTS.Region != "eastus" || cfg.TTS.Timeout != 5*time.Second ||
			len(cfg.TTS.SyncLocales) != 2 || cfg.TTS.SyncLocales[1] != "fr-FR" {
			t.Fatalf("TTS from environment = %+v", cfg.TTS)
		}
	})
	t.Run("negative timeout is rejected", func(t *testing.T) {
		cfg := validConfig()
		cfg.TTS.Timeout = -time.Second
		if err := cfg.Validate(); err == nil {
			t.Fatal("expected a negative TTS timeout to fail validation")
		}
	})
}

func TestEmailConfig(t *testing.T) {
	t.Setenv("PAYOS_CLIENT_ID", "test-client-id")
	t.Setenv("PAYOS_API_KEY", "test-api-key")
	t.Setenv("PAYOS_CHECKSUM_KEY", "test-checksum-key")
	names := []string{"EMAIL_PROVIDER", "EMAIL_FROM", "RESEND_API_KEY", "EMAIL_TIMEOUT", "EMAIL_WORKERS", "EMAIL_QUEUE_SIZE", "EMAIL_MAX_ATTEMPTS", "EMAIL_BACKOFF", "EMAIL_MODERATION_APPROVED_TEMPLATE_ID", "EMAIL_MODERATION_REJECTED_TEMPLATE_ID",
		"EMAIL_APPLICATION_INTERVIEWED_TEMPLATE_ID", "EMAIL_APPLICATION_INTERVIEW_REMINDER_TEMPLATE_ID", "EMAIL_POSTING_CLOSED_TEMPLATE_ID", "EMAIL_POSTING_SUBMITTED_TEMPLATE_ID",
		"EMAIL_WALLET_DEPOSIT_SUCCEEDED_TEMPLATE_ID", "EMAIL_WALLET_DEPOSIT_FAILED_TEMPLATE_ID", "EMAIL_WALLET_DEPOSIT_CANCELLED_TEMPLATE_ID",
		"EMAIL_MARKETPLACE_LISTING_APPROVED_TEMPLATE_ID", "EMAIL_MARKETPLACE_LISTING_REJECTED_TEMPLATE_ID", "EMAIL_MARKETPLACE_LISTING_SUSPENDED_TEMPLATE_ID", "EMAIL_MARKETPLACE_LISTING_DELISTED_TEMPLATE_ID",
		"EMAIL_MARKETPLACE_PURCHASE_RECEIPT_TEMPLATE_ID", "EMAIL_MARKETPLACE_PURCHASE_SOLD_TEMPLATE_ID"}
	reset := func() {
		for _, name := range names {
			t.Setenv(name, "")
			if err := os.Unsetenv(name); err != nil {
				t.Fatal(err)
			}
		}
	}

	t.Run("defaults only log and need no credentials", func(t *testing.T) {
		reset()
		cfg, err := Load(writeConfig(t, minimalYAML))
		if err != nil {
			t.Fatal(err)
		}
		want := EmailConfig{Provider: "log", Timeout: 10 * time.Second, Workers: 2, QueueSize: 256, MaxAttempts: 3, Backoff: time.Second}
		if cfg.Email != want {
			t.Fatalf("email defaults = %+v, want %+v", cfg.Email, want)
		}
	})
	t.Run("resend needs a key and a sender", func(t *testing.T) {
		reset()
		t.Setenv("EMAIL_PROVIDER", "resend")
		if _, err := Load(writeConfig(t, minimalYAML)); err == nil {
			t.Fatal("resend without credentials loaded")
		}
		t.Setenv("RESEND_API_KEY", "re_test")
		t.Setenv("EMAIL_FROM", "RoleCue <no-reply@example.test>")
		cfg, err := Load(writeConfig(t, minimalYAML))
		if err != nil {
			t.Fatal(err)
		}
		if cfg.Email.Provider != "resend" || cfg.Email.APIKey != "re_test" || cfg.Email.From == "" {
			t.Fatalf("email = %+v", cfg.Email)
		}
	})
	t.Run("loads hosted moderation template IDs", func(t *testing.T) {
		reset()
		t.Setenv("EMAIL_MODERATION_APPROVED_TEMPLATE_ID", "approved-template")
		t.Setenv("EMAIL_MODERATION_REJECTED_TEMPLATE_ID", "rejected-template")
		cfg, err := Load(writeConfig(t, minimalYAML))
		if err != nil {
			t.Fatal(err)
		}
		if cfg.Email.ModerationApprovedTemplateID != "approved-template" || cfg.Email.ModerationRejectedTemplateID != "rejected-template" {
			t.Fatal("template env bindings were not loaded")
		}
	})
	t.Run("loads state-change template IDs", func(t *testing.T) {
		reset()
		ids := map[string]func(EmailConfig) string{
			"EMAIL_APPLICATION_INTERVIEWED_TEMPLATE_ID":        func(c EmailConfig) string { return c.ApplicationInterviewedTemplateID },
			"EMAIL_APPLICATION_INTERVIEW_REMINDER_TEMPLATE_ID": func(c EmailConfig) string { return c.ApplicationInterviewReminderTemplateID },
			"EMAIL_POSTING_CLOSED_TEMPLATE_ID":                 func(c EmailConfig) string { return c.PostingClosedTemplateID },
			"EMAIL_POSTING_SUBMITTED_TEMPLATE_ID":              func(c EmailConfig) string { return c.PostingSubmittedTemplateID },
			"EMAIL_WALLET_DEPOSIT_SUCCEEDED_TEMPLATE_ID":       func(c EmailConfig) string { return c.WalletDepositSucceededTemplateID },
			"EMAIL_WALLET_DEPOSIT_FAILED_TEMPLATE_ID":          func(c EmailConfig) string { return c.WalletDepositFailedTemplateID },
			"EMAIL_WALLET_DEPOSIT_CANCELLED_TEMPLATE_ID":       func(c EmailConfig) string { return c.WalletDepositCancelledTemplateID },
			"EMAIL_MARKETPLACE_LISTING_APPROVED_TEMPLATE_ID":   func(c EmailConfig) string { return c.MarketplaceListingApprovedTemplateID },
			"EMAIL_MARKETPLACE_LISTING_REJECTED_TEMPLATE_ID":   func(c EmailConfig) string { return c.MarketplaceListingRejectedTemplateID },
			"EMAIL_MARKETPLACE_LISTING_SUSPENDED_TEMPLATE_ID":  func(c EmailConfig) string { return c.MarketplaceListingSuspendedTemplateID },
			"EMAIL_MARKETPLACE_LISTING_DELISTED_TEMPLATE_ID":   func(c EmailConfig) string { return c.MarketplaceListingDelistedTemplateID },
			"EMAIL_MARKETPLACE_PURCHASE_RECEIPT_TEMPLATE_ID":   func(c EmailConfig) string { return c.MarketplacePurchaseReceiptTemplateID },
			"EMAIL_MARKETPLACE_PURCHASE_SOLD_TEMPLATE_ID":      func(c EmailConfig) string { return c.MarketplacePurchaseSoldTemplateID },
		}
		for env := range ids {
			t.Setenv(env, "id-for-"+env)
		}
		cfg, err := Load(writeConfig(t, minimalYAML))
		if err != nil {
			t.Fatal(err)
		}
		for env, get := range ids {
			if got := get(cfg.Email); got != "id-for-"+env {
				t.Errorf("%s = %q, want %q", env, got, "id-for-"+env)
			}
		}
	})
	t.Run("state-change template IDs default to blank", func(t *testing.T) {
		reset()
		cfg, err := Load(writeConfig(t, minimalYAML))
		if err != nil {
			t.Fatal(err)
		}
		if cfg.Email.WalletDepositSucceededTemplateID != "" || cfg.Email.PostingClosedTemplateID != "" {
			t.Fatalf("a blank ID disables the notice, got %+v", cfg.Email)
		}
	})
	t.Run("rejects an unknown provider and out-of-range pool settings", func(t *testing.T) {
		for name, env := range map[string][2]string{
			"unknown provider": {"EMAIL_PROVIDER", "smtp"},
			"zero workers":     {"EMAIL_WORKERS", "0"},
			"too many workers": {"EMAIL_WORKERS", "33"},
			"empty queue":      {"EMAIL_QUEUE_SIZE", "0"},
			"zero attempts":    {"EMAIL_MAX_ATTEMPTS", "0"},
			"negative timeout": {"EMAIL_TIMEOUT", "-1s"},
		} {
			reset()
			t.Setenv(env[0], env[1])
			if _, err := Load(writeConfig(t, minimalYAML)); err == nil {
				t.Fatalf("%s: config loaded", name)
			}
		}
	})
}

func TestInterviewSTTConfidenceConfig(t *testing.T) {
	t.Setenv("PAYOS_CLIENT_ID", "test-client-id")
	t.Setenv("PAYOS_API_KEY", "test-api-key")
	t.Setenv("PAYOS_CHECKSUM_KEY", "test-checksum-key")
	const thresholdEnv = "INTERVIEW_STT_CONFIDENCE_THRESHOLD"
	t.Setenv(thresholdEnv, "")
	if err := os.Unsetenv(thresholdEnv); err != nil {
		t.Fatal(err)
	}
	defaults, err := Load(writeConfig(t, minimalYAML))
	if err != nil || defaults.Interview.STTConfidenceThreshold != 0.70 {
		t.Fatalf("expected STT confidence threshold default of 0.70, got %v", err)
	}
	for _, tc := range []struct {
		value string
		want  float64
		valid bool
	}{
		{"", 0, false}, {"0", 0, true}, {"0.8", 0.8, true}, {"1", 1, true},
		{"NaN", 0, false}, {"1.1", 0, false}, {"-0.01", 0, false}, {"word", 0, false},
	} {
		t.Run(tc.value, func(t *testing.T) {
			t.Setenv(thresholdEnv, tc.value)
			cfg, err := Load(writeConfig(t, minimalYAML))
			if (err == nil) != tc.valid || err == nil && cfg.Interview.STTConfidenceThreshold != tc.want {
				t.Fatalf("unexpected config or error for threshold %q: %v", tc.value, err)
			}
		})
	}
}

func TestInterviewFollowUpConfig(t *testing.T) {
	t.Setenv("PAYOS_CLIENT_ID", "test-client-id")
	t.Setenv("PAYOS_API_KEY", "test-api-key")
	t.Setenv("PAYOS_CHECKSUM_KEY", "test-checksum-key")
	for _, key := range []string{"INTERVIEW_FOLLOW_UP_LIMIT", "INTERVIEW_FOLLOW_UP_TIMEOUT"} {
		t.Setenv(key, "")
		if err := os.Unsetenv(key); err != nil {
			t.Fatal(err)
		}
	}

	cfg, err := Load(writeConfig(t, minimalYAML))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Interview.FollowUpLimit != 1 || cfg.Interview.FollowUpTimeout != 5*time.Second {
		t.Fatalf("defaults = %d, %s; want 1 follow-up within 5s", cfg.Interview.FollowUpLimit, cfg.Interview.FollowUpTimeout)
	}

	t.Setenv("INTERVIEW_FOLLOW_UP_LIMIT", "0")
	t.Setenv("INTERVIEW_FOLLOW_UP_TIMEOUT", "3s")
	cfg, err = Load(writeConfig(t, minimalYAML))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Interview.FollowUpLimit != 0 || cfg.Interview.FollowUpTimeout != 3*time.Second {
		t.Fatalf("from the environment = %d, %s; want 0 and 3s", cfg.Interview.FollowUpLimit, cfg.Interview.FollowUpTimeout)
	}

	for _, tc := range []struct {
		name    string
		limit   int
		timeout time.Duration
		ok      bool
	}{
		{"off", 0, 0, true},
		{"maximum", MaxInterviewFollowUpLimit, MaxInterviewFollowUpTimeout, true},
		{"negative limit", -1, 0, false},
		{"limit above maximum", MaxInterviewFollowUpLimit + 1, 0, false},
		{"timeout below minimum", 1, 500 * time.Millisecond, false},
		{"timeout above maximum", 1, MaxInterviewFollowUpTimeout + time.Second, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := InterviewConfig{FollowUpLimit: tc.limit, FollowUpTimeout: tc.timeout}.Validate()
			if (err == nil) != tc.ok {
				t.Fatalf("Validate() = %v, want ok=%t", err, tc.ok)
			}
		})
	}
}

func TestAnswerRetakeLimit(t *testing.T) {
	t.Setenv("PAYOS_CLIENT_ID", "test-client-id")
	t.Setenv("PAYOS_API_KEY", "test-api-key")
	t.Setenv("PAYOS_CHECKSUM_KEY", "test-checksum-key")
	t.Setenv("INTERVIEW_ANSWER_RETAKE_LIMIT", "")
	if err := os.Unsetenv("INTERVIEW_ANSWER_RETAKE_LIMIT"); err != nil {
		t.Fatal(err)
	}
	cfg, err := Load(writeConfig(t, minimalYAML))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Interview.AnswerRetakeLimit != 2 {
		t.Fatalf("default = %d, want 2", cfg.Interview.AnswerRetakeLimit)
	}
	t.Setenv("INTERVIEW_ANSWER_RETAKE_LIMIT", "0")
	if cfg, err = Load(writeConfig(t, minimalYAML)); err != nil || cfg.Interview.AnswerRetakeLimit != 0 {
		t.Fatalf("from the environment = %d, %v; want 0", cfg.Interview.AnswerRetakeLimit, err)
	}
	for limit, ok := range map[int]bool{-1: false, 0: true, MaxInterviewAnswerRetakeLimit: true, MaxInterviewAnswerRetakeLimit + 1: false} {
		if err := (InterviewConfig{AnswerRetakeLimit: limit}).Validate(); (err == nil) != ok {
			t.Errorf("Validate(%d) = %v, want ok=%t", limit, err, ok)
		}
	}
}

func TestAzureSTTProvider(t *testing.T) {
	if err := (InterviewConfig{STTProvider: "azure"}).Validate(); err != nil {
		t.Fatal(err)
	}
	if err := (InterviewConfig{STTProvider: "unknown"}).Validate(); err == nil {
		t.Fatal("unknown STT provider accepted")
	}
}
