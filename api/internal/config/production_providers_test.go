package config

import "testing"

// A production boot must not fall back to the fake transcriber or the log-only mailer without saying so.
func TestProductionRefusesPlaceholderProviders(t *testing.T) {
	for _, tc := range []struct {
		name    string
		modify  func(c *Config)
		wantErr string
	}{
		{"real providers", func(c *Config) {
			c.Email = EmailConfig{Provider: "resend", APIKey: "re_x", From: "a@example.test", Workers: 1, QueueSize: 1, MaxAttempts: 1}
			c.Email.AllowLogProvider = false
		}, ""},
		{"fake speech to text", func(c *Config) { c.Interview.STTProvider = STTProviderFake }, "interview.stt_provider=azure"},
		{"unset speech to text", func(c *Config) { c.Interview.STTProvider = "" }, "interview.stt_provider=azure"},
		{"fake speech to text asked for", func(c *Config) { c.Interview.STTProvider, c.Interview.AllowFakeSTT = STTProviderFake, true }, ""},
		{"log-only mail", func(c *Config) { c.Email.AllowLogProvider = false }, "email.provider=resend"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg := prodConfig()
			tc.modify(&cfg)
			assertValidate(t, cfg, tc.wantErr)
		})
	}
}
