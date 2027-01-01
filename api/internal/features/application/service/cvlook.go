package service

import (
	"context"
	"strings"

	roleprofileservice "github.com/cog-forge/rolecue/api/internal/features/roleprofile/service"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// Words a CV almost always carries two of, in English or Vietnamese. An e-mail address counts as one.
var cvMarkers = []string{
	"@", "experience", "education", "skill", "project", "intern", "university", "curriculum", "resume",
	"kinh nghiệm", "học vấn", "kỹ năng", "dự án", "thực tập", "đại học",
}

// looksUnlikeCV is true when the text of a PDF reads like something else than a CV.
func looksUnlikeCV(text string) bool {
	text = strings.ToLower(text)
	if strings.TrimSpace(text) == "" {
		return false
	}
	found := 0
	for _, marker := range cvMarkers {
		if strings.Contains(text, marker) {
			found++
		}
	}
	return found < 2
}

// checkCVText refuses a PDF with nothing to read, and asks before one that does not read like a CV is sent.
// A PDF the reader cannot open for any other reason is left to the Recruiter, as before.
func (s *Service) checkCVText(ctx context.Context, data []byte, sendAnyway bool) error {
	read := s.cvText
	if read == nil {
		read = roleprofileservice.ExtractPDFText
	}
	text, err := read(ctx, data)
	if apperror.IsCode(err, apperror.CodePDFNoText) {
		return apperror.New(apperror.CodePDFNoText, "This PDF has no readable text. Upload a CV with selectable text.")
	}
	if err == nil && !sendAnyway && looksUnlikeCV(text) {
		return apperror.New(apperror.CodeCVLooksWrong, "This file does not read like a CV.")
	}
	return nil
}
