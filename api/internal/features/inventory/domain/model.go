package domain

import (
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

const InitialCapacity int32 = 3

// PricePerSlot is what one avatar storage slot costs in coins until an Admin changes it: the default of the avatar
// slot price business setting (Decision 7), and the price of a repository nobody wired a live settings source into.
const PricePerSlot int32 = 1

// MaxInventorySlots caps the capacity of one inventory. The inventories_slot_max CHECK in migration
// 000023 holds the same number, and UpdateInventorySlot refuses a purchase that would pass it.
const MaxInventorySlots int32 = 100

type Capacity struct {
	Capacity  int32 `json:"capacity"`
	Used      int64 `json:"used"`
	Available int64 `json:"available"`
	IsFull    bool  `json:"is_full"`
}

// Avatar sources: an Avaturn GLB run through the converter, or a ready-made VRM 1.0 the owner uploaded.
const (
	SourceConverted = "converted"
	SourceUploaded  = "uploaded"
)

// VRMMeta is what an uploaded VRM 1.0 says about itself, already sanitized for display. Converted avatars have none.
type VRMMeta struct {
	SpecVersion          string   `json:"spec_version"`
	Name                 string   `json:"name"`
	Authors              []string `json:"authors"`
	CopyrightInformation string   `json:"copyright_information"`
	LicenseURL           string   `json:"license_url"`
	AvatarPermission     string   `json:"avatar_permission"`
	CommercialUsage      string   `json:"commercial_usage"`
	CreditNotation       string   `json:"credit_notation"`
	Modification         string   `json:"modification"`
	AllowRedistribution  bool     `json:"allow_redistribution"`
	LipSync              bool     `json:"lip_sync"`
	Triangles            int      `json:"triangles"`
	Textures             int      `json:"textures"`
	// RightsConfirmation is which statement the owner confirmed on upload (RightsRightToUse or RightsAuthor) and
	// RightsConfirmedAt when. Set by the API from the model's own licence, never taken from the client.
	RightsConfirmation string     `json:"rights_confirmation,omitempty"`
	RightsConfirmedAt  *time.Time `json:"rights_confirmed_at,omitempty"`
}

const (
	// RightsRightToUse: "I have the right to use this model."
	RightsRightToUse = "right_to_use"
	// RightsAuthor: "I am the author of this model." Asked when the model's licence says only its author may use it.
	RightsAuthor = "author"
)

type Avatar struct {
	ID          uuid.UUID `json:"id"`
	Name        string    `json:"name"`
	Personality string    `json:"personality"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
	// Source is "converted" or "uploaded"; VRM is set only for uploaded models.
	Source string   `json:"source,omitempty"`
	VRM    *VRMMeta `json:"vrm,omitempty"`
	// Purchased and Listing say why an avatar can or cannot be sold. They are set only in the list of the inventory.
	Purchased bool           `json:"purchased,omitempty"`
	// Gender is read from the model's names, for a warning about the voice; empty when they do not say.
	Gender string `json:"gender,omitempty"`
	Listing   *AvatarListing `json:"listing,omitempty"`
}

// AvatarListing is the owner's own Marketplace listing of an avatar's model.
type AvatarListing struct {
	ID     uuid.UUID `json:"id"`
	Status string    `json:"status" enums:"draft,pending,active,rejected,delisted,suspended"`
}

type CreateAvatarInput struct {
	Name        string `json:"name"`
	Personality string `json:"personality"`
}

func (m *CreateAvatarInput) Validate() error {
	if issues := m.issues(); len(issues) > 0 {
		return apperror.Invalid("invalid avatar metadata", issues...)
	}
	return nil
}

// issues trims the text fields and lists the ones that are refused.
func (m *CreateAvatarInput) issues() []apperror.FieldIssue {
	m.Name = strings.TrimSpace(m.Name)
	m.Personality = strings.TrimSpace(m.Personality)
	var issues []apperror.FieldIssue
	for _, f := range []struct {
		name, value string
		max         int
	}{{"name", m.Name, 100}, {"personality", m.Personality, 2000}} {
		if issue, ok := metadataIssue(f.name, f.value, f.max); !ok {
			issues = append(issues, issue)
		}
	}
	return issues
}

// metadataIssue checks one trimmed avatar text field: required, at most max characters, valid UTF-8 without NUL.
func metadataIssue(field, value string, max int) (apperror.FieldIssue, bool) {
	switch {
	case !utf8.ValidString(value) || strings.ContainsRune(value, '\x00'):
		return apperror.Field(field, apperror.ReasonInvalid), false
	case value == "":
		return apperror.Field(field, apperror.ReasonRequired), false
	case utf8.RuneCountInString(value) > max:
		return apperror.TooLong(field, max), false
	}
	return apperror.FieldIssue{}, true
}

// VRMCompleteInput is the body that finishes a VRM upload: the avatar's details and the owner's confirmation that
// they may use the model. Which statement they confirmed depends on the model's licence and is decided by the API.
type VRMCompleteInput struct {
	CreateAvatarInput
	RightsConfirmed bool `json:"rights_confirmed"`
}

// Validate names every refused field at once, the confirmation included, so a form can show them together.
func (m *VRMCompleteInput) Validate() error {
	issues := m.issues()
	if !m.RightsConfirmed {
		issues = append(issues, apperror.Field("rights_confirmed", apperror.ReasonRequired))
	}
	if len(issues) == 0 {
		return nil
	}
	if len(issues) == 1 && issues[0].Field == "rights_confirmed" {
		return apperror.Invalid("rights_confirmed must be true: confirm you may use this model", issues...)
	}
	return apperror.Invalid("invalid avatar metadata", issues...)
}

// StoredAvatar keeps the private object key out of the public DTO.
type StoredAvatar struct {
	Avatar
	ModelPath string `json:"-"`
}

type ModelAccess struct {
	URL       string            `json:"url"`
	Method    string            `json:"method"`
	Headers   map[string]string `json:"headers"`
	ExpiresAt time.Time         `json:"expires_at"`
}

type AvatarDetail struct {
	Avatar
	ModelAccess ModelAccess `json:"model_access"`
}

type SlotPurchaseRequest struct {
	Amount int32 `json:"amount" minimum:"1"`
}

// SlotPurchase is the inventory summary after a slot purchase, in the fields of GET /inventory, with
// the wallet balance after the debit.
type SlotPurchase struct {
	Capacity
	Balance int32 `json:"balance"`
}
