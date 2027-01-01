// Package domain holds the Avatar Marketplace listing model, its state machine and payload validation
// (KAN-363, KAN-365, KAN-367). Everything here is pure; storage and authorisation live elsewhere.
package domain

import (
	"fmt"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// The upper limits mirror the CHECK constraints of migration 000036; validation fails first so a client never
// sees a raw constraint error. The minimums are checked here only: listings written before them stay as they are.
const (
	MinTitle       = 3
	MaxTitle       = 100
	MinDescription = 10
	MaxText        = 2000
	MinPriceCoins  = 1
	MaxPriceCoins  = 1_000_000
	MaxSearchQuery = 100
	MaxPageSize    = 50
	DefaultPage    = 20
	MaxOffset      = 10_000
)

type Status string

const (
	StatusDraft     Status = "draft"
	StatusPending   Status = "pending"
	StatusActive    Status = "active"
	StatusRejected  Status = "rejected"
	StatusDelisted  Status = "delisted"
	StatusSuspended Status = "suspended"
)

func (s Status) Valid() bool {
	switch s {
	case StatusDraft, StatusPending, StatusActive, StatusRejected, StatusDelisted, StatusSuspended:
		return true
	}
	return false
}

// The state machine:
//
//	draft ----submit----> pending ----approve----> active ----delist (seller)----> delisted
//	rejected --submit-->  pending ----reject-----> rejected   active --suspend (admin)--> suspended
//
// delisted and suspended are terminal in the MVP (no relist, no unsuspend). Only draft and rejected are
// editable; the payload of pending and active listings never changes.
func (s Status) CanEdit() bool    { return s == StatusDraft || s == StatusRejected }
func (s Status) CanDelete() bool  { return s == StatusDraft || s == StatusRejected }
func (s Status) CanSubmit() bool  { return s == StatusDraft || s == StatusRejected }
func (s Status) CanDelist() bool  { return s == StatusActive }
func (s Status) CanApprove() bool { return s == StatusPending }
func (s Status) CanReject() bool  { return s == StatusPending }
func (s Status) CanSuspend() bool { return s == StatusActive }

// Purchasable is the only status the checkout lane may sell.
func (s Status) Purchasable() bool { return s == StatusActive }

// Payload is what a seller writes and an Admin reviews.
type Payload struct {
	Title       string
	Description *string
	PriceCoins  int32
}

func invalid(msg string) error { return apperror.New(apperror.CodeValidation, msg) }

func requiredText(name, value string, max int) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", invalid(name + " is required")
	}
	if utf8.RuneCountInString(value) > max {
		return "", invalid(name + " is too long")
	}
	return value, nil
}

// The fewest different letters a real name and a real sentence have. Fewer means symbols, digits or a few keys
// pressed again and again.
const (
	nameLetters     = 2
	sentenceLetters = 5
)

// contentText is requiredText for what buyers read: long enough, and not only symbols or repeated characters.
func contentText(name, value string, minRunes, maxRunes, letters int) (string, error) {
	value, err := requiredText(name, value, maxRunes)
	if err != nil {
		return "", err
	}
	if utf8.RuneCountInString(value) < minRunes {
		return "", invalid(fmt.Sprintf("%s must be at least %d characters", name, minRunes))
	}
	seen := map[rune]bool{}
	for _, r := range value {
		if unicode.IsLetter(r) {
			seen[unicode.ToLower(r)] = true
		}
	}
	if len(seen) < letters {
		return "", invalid(name + " must be real words, not symbols or repeated characters")
	}
	return value, nil
}

// Normalize trims the text and checks every bound, with the price inside the hard limits.
func (p Payload) Normalize() (Payload, error) {
	return p.NormalizeWithin(MinPriceCoins, MaxPriceCoins)
}

// NormalizeWithin is Normalize with the price inside the range an Admin configured (never wider than the hard
// limits, which the database CHECK repeats). It applies to creating, editing and submitting a listing; a
// purchase of an existing listing is checked against the hard limits only, so a listing stays buyable after the
// range narrows.
func (p Payload) NormalizeWithin(minPrice, maxPrice int32) (Payload, error) {
	var err error
	// A title is one line.
	title := strings.Join(strings.Fields(p.Title), " ")
	if p.Title, err = contentText("title", title, MinTitle, MaxTitle, nameLetters); err != nil {
		return Payload{}, err
	}
	if p.Description != nil && strings.TrimSpace(*p.Description) == "" {
		p.Description = nil
	}
	if p.Description != nil {
		description, err := contentText("description", *p.Description, MinDescription, MaxText, sentenceLetters)
		if err != nil {
			return Payload{}, err
		}
		p.Description = &description
	}
	if p.PriceCoins < minPrice || p.PriceCoins > maxPrice {
		return Payload{}, invalid(fmt.Sprintf("price_coins must be between %d and %d", minPrice, maxPrice))
	}
	return p, nil
}

// NormalizeReason checks the reason of a reject or suspend (required, at most 2000 characters).
func NormalizeReason(reason string) (string, error) {
	text, err := requiredText("reason", reason, MaxText)
	if err == nil && !textsafe.Meaningful(text, textsafe.MinReasonRunes) {
		return "", invalid("reason is too short to act on")
	}
	return text, err
}

// Listing is a seller's or Admin's view of one listing. It never carries the model key.
// ImageSharingConsentVersion names the wording of the consent a seller gives when submitting a listing:
// "I agree to share the personal image in this avatar, including my face, with other users on the
// Marketplace." Change it whenever that wording changes, so each listing records what its seller agreed to.
const ImageSharingConsentVersion = "2026-12-20"

type Listing struct {
	ID         uuid.UUID
	SellerID   uuid.UUID
	SellerName string
	// SellerEmail is read with one listing, for the Admin who reviews it; never part of a public view.
	SellerEmail string
	AssetID     uuid.UUID
	AssetStatus string
	Payload
	Status     Status
	ReviewedBy *uuid.UUID
	ReviewedAt *time.Time
	ReviewNote *string
	// When the seller last agreed to share the avatar's personal image, and to which wording. Nil for a
	// listing that has not been submitted since the consent was introduced.
	ImageSharingConsentAt      *time.Time
	ImageSharingConsentVersion *string
	CreatedAt                  time.Time
	UpdatedAt                  time.Time
}

// CatalogItem is the buyer's view of an active listing.
type CatalogItem struct {
	ID           uuid.UUID
	AssetID      uuid.UUID
	ModelPath    string `json:"-"`
	Title        string
	Description  *string
	PriceCoins   int32
	SellerName   string
	AlreadyOwned bool
	IsOwnListing bool
	CreatedAt    time.Time
}

// EligibleAvatar is an avatar the seller may start a listing from.
type EligibleAvatar struct {
	AvatarID uuid.UUID
	AssetID  uuid.UUID
	Name     string
}

// MaxPreviewBytes bounds a preview image. A 480x600 portrait is a few tens of KB; the limit leaves room for
// detail without letting the endpoint store arbitrary files.
const MaxPreviewBytes = 512 << 10

// PreviewKey is the storage key by convention for a listing's preview image; it never points at the VRM.
func PreviewKey(asset uuid.UUID) string { return "previews/" + asset.String() + ".webp" }

type CatalogSort string

const (
	SortNewest    CatalogSort = "newest"
	SortPriceAsc  CatalogSort = "price_asc"
	SortPriceDesc CatalogSort = "price_desc"
	SortTitleAsc  CatalogSort = "title_asc"
	// SortPopular puts first the avatars that most people other than the seller hold.
	SortPopular CatalogSort = "popular"
)

type ListFilter struct {
	Status *Status
	Query  string
	Sort   CatalogSort
	// MinPrice and MaxPrice are coins, both inclusive; nil leaves that side open. Catalog only.
	MinPrice *int32
	MaxPrice *int32
	// AvailableOnly leaves out what the caller already owns or sells. Catalog only.
	AvailableOnly bool
	Limit         int32
	Offset        int32
}
