package config

import (
	"fmt"
	"net/url"
	"strings"
	"time"
)

// VideoAnalysisConfig holds the Azure Content Understanding analyzer that reads a recruitment recording when a
// Recruiter asks. Endpoint and APIKey are required to switch the feature on; with neither set the API still
// starts and the feature reports itself unavailable. The key is env only, never YAML.
type VideoAnalysisConfig struct {
	// Endpoint is the resource URL, for example https://name.services.ai.azure.com (AZURE_CU_ENDPOINT).
	Endpoint string `mapstructure:"endpoint"`
	// APIKey is the resource key (AZURE_CU_API_KEY).
	APIKey string `mapstructure:"api_key"`
	// AnalyzerID is the analyzer built for the recordings (AZURE_CU_ANALYZER_ID).
	AnalyzerID string `mapstructure:"analyzer_id"`
	// APIVersion is the REST API version (AZURE_CU_API_VERSION).
	APIVersion string `mapstructure:"api_version"`
	// Timeout is how long a started analysis may run before it is failed (VIDEO_ANALYSIS_TIMEOUT).
	Timeout time.Duration `mapstructure:"timeout"`
}

// Defaults of the analyzer settings.
const (
	DefaultVideoAnalyzerID  = "rolecue_video_analysis_v1"
	DefaultVideoAPIVersion  = "2025-11-01"
	DefaultVideoAnalysisTTL = 90 * time.Minute
	MinVideoAnalysisTimeout = 5 * time.Minute
	MaxVideoAnalysisTimeout = 6 * time.Hour
)

// Resolved returns the settings with their defaults filled in.
func (c VideoAnalysisConfig) Resolved() VideoAnalysisConfig {
	c.Endpoint, c.APIKey = strings.TrimSpace(c.Endpoint), strings.TrimSpace(c.APIKey)
	if c.AnalyzerID = strings.TrimSpace(c.AnalyzerID); c.AnalyzerID == "" {
		c.AnalyzerID = DefaultVideoAnalyzerID
	}
	if c.APIVersion = strings.TrimSpace(c.APIVersion); c.APIVersion == "" {
		c.APIVersion = DefaultVideoAPIVersion
	}
	if c.Timeout == 0 {
		c.Timeout = DefaultVideoAnalysisTTL
	}
	return c
}

// Enabled reports whether the feature is configured: an endpoint and a key.
func (c VideoAnalysisConfig) Enabled() bool {
	return strings.TrimSpace(c.Endpoint) != "" && strings.TrimSpace(c.APIKey) != ""
}

func (c VideoAnalysisConfig) validate() error {
	endpoint, key := strings.TrimSpace(c.Endpoint), strings.TrimSpace(c.APIKey)
	if endpoint == "" && key == "" {
		return nil
	}
	if endpoint == "" || key == "" {
		return fmt.Errorf("ai.video_analysis: AZURE_CU_ENDPOINT and AZURE_CU_API_KEY must be set together")
	}
	if u, err := url.Parse(endpoint); err != nil || u.Scheme != "https" || u.Host == "" {
		return fmt.Errorf("ai.video_analysis: AZURE_CU_ENDPOINT must be an https URL")
	}
	if t := c.Resolved().Timeout; t < MinVideoAnalysisTimeout || t > MaxVideoAnalysisTimeout {
		return fmt.Errorf("ai.video_analysis: timeout must be between %s and %s", MinVideoAnalysisTimeout, MaxVideoAnalysisTimeout)
	}
	return nil
}

var videoAnalysisEnv = map[string]string{
	"ai.video_analysis.endpoint":    "AZURE_CU_ENDPOINT",
	"ai.video_analysis.api_key":     "AZURE_CU_API_KEY",
	"ai.video_analysis.analyzer_id": "AZURE_CU_ANALYZER_ID",
	"ai.video_analysis.api_version": "AZURE_CU_API_VERSION",
	"ai.video_analysis.timeout":     "VIDEO_ANALYSIS_TIMEOUT",
}
