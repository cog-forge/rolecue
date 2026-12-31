package domain

import (
	"encoding/json"
	"regexp"
)

var (
	femaleModel = regexp.MustCompile(`(?i)(^|[^a-z])(female|woman)([^a-z]|$)`)
	maleModel   = regexp.MustCompile(`(?i)(^|[^a-z])(male|man)([^a-z]|$)`)
	// The VALID library names its models "AIAN F 1 Busi" and "AIAN M 1 Busi".
	validModel = regexp.MustCompile(`(^| )([FM]) \d`)
)

// ModelGender tells "female" or "male" from a model's file name or its VRM name, or "" when neither says.
func ModelGender(modelPath string, vrmMeta []byte) string {
	var meta struct {
		Name string `json:"name"`
	}
	_ = json.Unmarshal(vrmMeta, &meta) // no readable metadata is simply no hint
	for _, name := range []string{modelPath, meta.Name} {
		switch {
		case femaleModel.MatchString(name):
			return "female"
		case maleModel.MatchString(name):
			return "male"
		}
	}
	if found := validModel.FindStringSubmatch(meta.Name); found != nil {
		if found[2] == "F" {
			return "female"
		}
		return "male"
	}
	return ""
}
