package domain

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

// GradeBand is one colour range of a grade: from just above the previous band's UpTo (0 for the first) to
// UpTo percent inclusive.
type GradeBand struct {
	UpTo int `json:"up_to"`
	// Label is the Recruiter's name for the range; empty lets the client show its own.
	Label string `json:"label"`
	// Color is #rrggbb.
	Color string `json:"color"`
}

const (
	// MaxGradeBands bounds one Recruiter's list.
	MaxGradeBands = 20
	// MaxGradeBandLabel is the longest band name, in characters.
	MaxGradeBandLabel = 30
)

// DefaultGradeBands are red up to half the points, amber up to 70 percent and green above. The client uses
// the same three for a Candidate's own practice report.
func DefaultGradeBands() []GradeBand {
	return []GradeBand{{UpTo: 50, Color: "#dc2626"}, {UpTo: 70, Color: "#d97706"}, {UpTo: 100, Color: "#16a34a"}}
}

var hexColor = regexp.MustCompile(`^#[0-9a-f]{6}$`)

// NormalizeGradeBands checks a Recruiter's bands and returns them trimmed with lower-case colours. The bands
// must end at rising percentages and the last at 100, so every grade has exactly one colour.
func NormalizeGradeBands(bands []GradeBand) ([]GradeBand, error) {
	if len(bands) < 1 || len(bands) > MaxGradeBands {
		return nil, fmt.Errorf("give 1 to %d ranges", MaxGradeBands)
	}
	out := make([]GradeBand, len(bands))
	previous := -1
	for i, band := range bands {
		band.Label = strings.TrimSpace(band.Label)
		band.Color = strings.ToLower(strings.TrimSpace(band.Color))
		if band.UpTo <= previous || band.UpTo < 0 || band.UpTo > 100 {
			return nil, fmt.Errorf("each range must end above the one before it, from 0 to 100 percent")
		}
		if !utf8.ValidString(band.Label) || utf8.RuneCountInString(band.Label) > MaxGradeBandLabel {
			return nil, fmt.Errorf("a range name is limited to %d characters", MaxGradeBandLabel)
		}
		if !hexColor.MatchString(band.Color) {
			return nil, fmt.Errorf("a colour must be written as #rrggbb")
		}
		previous, out[i] = band.UpTo, band
	}
	if previous != 100 {
		return nil, fmt.Errorf("the last range must end at 100 percent")
	}
	return out, nil
}

// GradeBandList is what a Recruiter reads: the bands in force and whether they are the built-in ones.
type GradeBandList struct {
	Bands     []GradeBand `json:"bands"`
	IsDefault bool        `json:"is_default"`
}
