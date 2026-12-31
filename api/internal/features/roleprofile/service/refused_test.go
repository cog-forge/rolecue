package service

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

func TestRefused(t *testing.T) {
	yes, no := true, false
	tests := []struct {
		name string
		in   domain.ExtractionCandidate
		want apperror.Code
	}{
		{"software job description", domain.ExtractionCandidate{DocumentType: "job_description", SoftwareRole: &yes}, ""},
		{"model did not say", domain.ExtractionCandidate{}, ""},
		{"a CV", domain.ExtractionCandidate{DocumentType: "resume", SoftwareRole: &yes}, apperror.CodeNotJobDescription},
		{"meaningless text", domain.ExtractionCandidate{DocumentType: "other", SoftwareRole: &no}, apperror.CodeNotJobDescription},
		{"a head chef", domain.ExtractionCandidate{DocumentType: "job_description", SoftwareRole: &no}, apperror.CodeUnsupportedRole},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := Refused(tt.in)
			if tt.want == "" {
				if err != nil {
					t.Fatalf("refused a supported text: %v", err)
				}
				return
			}
			assertCode(t, err, tt.want)
		})
	}
}
