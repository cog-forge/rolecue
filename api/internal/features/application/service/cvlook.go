package service

import (
	"context"
	"strings"

	roleprofileservice "github.com/cog-forge/rolecue/api/internal/features/roleprofile/service"
)

// Words a CV almost always carries two of, in English or Vietnamese. An e-mail address counts as one.
var cvMarkers = []string{
	"@", "experience", "education", "skill", "project", "intern", "university", "curriculum", "resume",
	"kinh nghiệm", "học vấn", "kỹ năng", "dự án", "thực tập", "đại học",
}

// looksUnlikeCV is true when the text of a PDF reads like something else than a CV. It only warns: a file
// that cannot be read (a scan) is left alone, and nothing is ever refused here.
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

func unlikeCV(ctx context.Context, data []byte) bool {
	text, err := roleprofileservice.PopplerParser{}.Parse(ctx, data)
	return err == nil && looksUnlikeCV(text)
}
