// Package domain holds the Admin business settings as the Admin sees them: the saved version, the defaults in
// force while nothing is saved, and who saved what and when.
package domain

import (
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/google/uuid"
)

// Stored is one saved version.
type Stored struct {
	ID            uuid.UUID
	Version       int32
	Values        bizsettings.Values
	UpdatedBy     uuid.UUID
	UpdatedByName string
	UpdatedAt     time.Time
}

// Bound is the inclusive range of one setting, as the Admin form shows it.
type Bound struct {
	Min int32 `json:"min"`
	Max int32 `json:"max"`
}

// Settings is what the Admin reads: the values in force (the defaults at version 0), the defaults, the bound of
// every field and the last save.
type Settings struct {
	Version       int32
	Values        bizsettings.Values
	Defaults      bizsettings.Values
	Bounds        map[string]Bound
	UpdatedAt     *time.Time
	UpdatedByName string
}

// Bounds lists the bound of every setting by key.
func Bounds() map[string]Bound {
	out := map[string]Bound{}
	for _, f := range bizsettings.Fields() {
		out[f.Key] = Bound{Min: f.Bound.Min, Max: f.Bound.Max}
	}
	return out
}
