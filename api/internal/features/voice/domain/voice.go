package domain

import "github.com/google/uuid"

// Voice is an active voice profile as Candidates and Recruiters see it when choosing one. Usage
// counts and inactive voices stay in the Admin catalog. Locale (for example "en-US") and Gender
// ("Female", "Male") come from the provider sync and are null for legacy voices that never had one.
type Voice struct {
	ID     uuid.UUID `json:"id"`
	Name   string    `json:"name"`
	Locale *string   `json:"locale"`
	Gender *string   `json:"gender"`
}

// ListFilter pages the active voices.
type ListFilter struct {
	Limit  int32
	Offset int32
}

// PreviewTarget is what speaking a sample needs from an active voice: the provider's own voice id
// and the locale the sample sentence is chosen by (empty when the voice has none).
type PreviewTarget struct {
	ProviderVoiceID string
	Locale          string
}

// Preview is a short spoken sample: a complete, playable audio file.
type Preview struct {
	Audio    []byte
	MimeType string
}
