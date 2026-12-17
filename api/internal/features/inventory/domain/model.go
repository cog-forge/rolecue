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

// MaxSlotsPerPurchase bounds the slots one purchase request may buy.
const MaxSlotsPerPurchase int32 = 10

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
}

type Avatar struct {
	ID          uuid.UUID `json:"id"`
	Name        string    `json:"name"`
	Personality string    `json:"personality"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
	// Source is "converted" or "uploaded"; VRM is set only for uploaded models.
	Source string   `json:"source,omitempty"`
	VRM    *VRMMeta `json:"vrm,omitempty"`
}

type CreateAvatarInput struct {
	Name        string `json:"name"`
	Personality string `json:"personality"`
}

func (m *CreateAvatarInput) Validate() error {
	m.Name = strings.TrimSpace(m.Name)
	m.Personality = strings.TrimSpace(m.Personality)
	if !utf8.ValidString(m.Name) || m.Name == "" || utf8.RuneCountInString(m.Name) > 100 || strings.ContainsRune(m.Name, '\x00') ||
		!utf8.ValidString(m.Personality) || m.Personality == "" || utf8.RuneCountInString(m.Personality) > 2000 || strings.ContainsRune(m.Personality, '\x00') {
		return apperror.New(apperror.CodeValidation, "invalid avatar metadata")
	}
	return nil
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
	Amount int32 `json:"amount" minimum:"1" maximum:"10"`
}

// SlotPurchase is the inventory summary after a slot purchase, in the fields of GET /inventory, with
// the wallet balance after the debit.
type SlotPurchase struct {
	Capacity
	Balance int32 `json:"balance"`
}
