package config

import (
	"testing"
	"time"
)

func TestVideoAnalysisConfigDefaultsAndEnabled(t *testing.T) {
	if (VideoAnalysisConfig{}).Enabled() {
		t.Error("an empty config must be off")
	}
	if (VideoAnalysisConfig{Endpoint: "https://x.example"}).Enabled() || (VideoAnalysisConfig{APIKey: "k"}).Enabled() {
		t.Error("an endpoint or a key alone must be off")
	}
	r := VideoAnalysisConfig{Endpoint: " https://x.example ", APIKey: " k "}.Resolved()
	if !r.Enabled() || r.Endpoint != "https://x.example" || r.APIKey != "k" || r.AnalyzerID != DefaultVideoAnalyzerID ||
		r.APIVersion != DefaultVideoAPIVersion || r.Timeout != DefaultVideoAnalysisTTL {
		t.Fatalf("resolved = %+v", r)
	}
	kept := VideoAnalysisConfig{AnalyzerID: "mine", APIVersion: "2026-01-01", Timeout: time.Hour}.Resolved()
	if kept.AnalyzerID != "mine" || kept.APIVersion != "2026-01-01" || kept.Timeout != time.Hour {
		t.Fatalf("explicit values must stay: %+v", kept)
	}
}

func TestVideoAnalysisConfigValidate(t *testing.T) {
	good := VideoAnalysisConfig{Endpoint: "https://x.example", APIKey: "k"}
	for name, c := range map[string]VideoAnalysisConfig{
		"off":          {},
		"on":           good,
		"explicit ttl": {Endpoint: "https://x.example", APIKey: "k", Timeout: time.Hour},
	} {
		if err := c.validate(); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	for name, c := range map[string]VideoAnalysisConfig{
		"endpoint only": {Endpoint: "https://x.example"},
		"key only":      {APIKey: "k"},
		"http endpoint": {Endpoint: "http://x.example", APIKey: "k"},
		"no host":       {Endpoint: "https://", APIKey: "k"},
		"ttl too short": {Endpoint: "https://x.example", APIKey: "k", Timeout: time.Minute},
		"ttl too long":  {Endpoint: "https://x.example", APIKey: "k", Timeout: 24 * time.Hour},
	} {
		if err := c.validate(); err == nil {
			t.Errorf("%s: want an error", name)
		}
	}
}
