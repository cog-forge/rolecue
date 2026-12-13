// Package service is the Admin side of the business settings: read and save the bounded values. Every other
// service reads them through a bizsettings.Source, so a save applies to what starts after it.
package service

import (
	"context"
	"fmt"

	"github.com/cog-forge/rolecue/api/internal/features/admin/businesssettings/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

const adminRole = "admin"

// Repository is the persistence of the settings versions.
type Repository interface {
	Current(ctx context.Context) (domain.Stored, bool, error)
	Save(ctx context.Context, adminID uuid.UUID, expectedVersion int32, values bizsettings.Values) (domain.Stored, error)
}

// Applier receives the saved values so this instance serves them at once. The cached source implements it.
type Applier interface{ Set(bizsettings.Values) }

// EntitlementInvalidator drops cached entitlement values for one user (or all users when uuid.Nil).
type EntitlementInvalidator interface {
	Invalidate(userID uuid.UUID)
}

type Service struct {
	repository   Repository
	defaults     bizsettings.Values
	applier      Applier
	cache        cache.Store
	entitlements EntitlementInvalidator
}

// SetCache installs the optional cache store; nil disables caching.
func (s *Service) SetCache(c cache.Store) { s.cache = c }

// SetEntitlementInvalidator installs the optional qbank2 entitlements invalidator.
func (s *Service) SetEntitlementInvalidator(inv EntitlementInvalidator) { s.entitlements = inv }

// New takes the values in force while nothing is saved (the startup config) and, optionally, the live source
// to refresh after a save.
func New(repository Repository, defaults bizsettings.Values, applier Applier) (*Service, error) {
	if repository == nil {
		return nil, fmt.Errorf("business settings repository is required")
	}
	return &Service{repository: repository, defaults: defaults, applier: applier}, nil
}

func authorize(role string) error {
	if role != adminRole {
		return apperror.New(apperror.CodeForbidden, "only administrators can manage business settings")
	}
	return nil
}

// Get returns the current settings, or the defaults at version 0 when nothing was saved. The role is checked
// before anything is read.
func (s *Service) Get(ctx context.Context, role string) (domain.Settings, error) {
	if err := authorize(role); err != nil {
		return domain.Settings{}, err
	}
	stored, found, err := s.repository.Current(ctx)
	if err != nil {
		return domain.Settings{}, err
	}
	return s.settings(stored, found), nil
}

// Save validates the values and appends them as the next version. expectedVersion is the version the Admin
// loaded (0 before the first save); any other current version is BUSINESS_SETTINGS_VERSION_CONFLICT and
// writes nothing. The role and the bounds are checked before the repository is touched.
func (s *Service) Save(ctx context.Context, adminID uuid.UUID, role string, expectedVersion int32, values bizsettings.Values) (domain.Settings, error) {
	if err := authorize(role); err != nil {
		return domain.Settings{}, err
	}
	if expectedVersion < 0 {
		return domain.Settings{}, apperror.New(apperror.CodeValidation, "expected_version must not be negative")
	}
	if err := values.Validate(); err != nil {
		return domain.Settings{}, err
	}
	previous, found, err := s.repository.Current(ctx)
	if err != nil {
		return domain.Settings{}, err
	}
	saved, err := s.repository.Save(ctx, adminID, expectedVersion, values)
	if err != nil {
		return domain.Settings{}, err
	}
	if s.applier != nil {
		s.applier.Set(saved.Values)
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal())
	}
	if s.entitlements != nil {
		s.entitlements.Invalidate(uuid.Nil)
	}
	before := s.defaults
	if found {
		before = previous.Values
	}
	// Keys and numbers only: the values are bounded integers, never free text.
	logger.FromContext(ctx).Info("business settings saved",
		logger.Op("admin.business_settings_save"),
		logger.String("admin_id", adminID.String()),
		logger.Int("version", int(saved.Version)),
		logger.String("changed", fmt.Sprint(changedFields(before, saved.Values))),
	)
	return s.settings(saved, true), nil
}

func (s *Service) settings(stored domain.Stored, found bool) domain.Settings {
	settings := domain.Settings{Defaults: s.defaults, Values: s.defaults, Bounds: domain.Bounds()}
	if !found {
		return settings
	}
	settings.Version = stored.Version
	settings.Values = stored.Values
	updated := stored.UpdatedAt
	settings.UpdatedAt = &updated
	settings.UpdatedByName = stored.UpdatedByName
	return settings
}

// changedFields names the settings that differ, as "key: old -> new".
func changedFields(before, after bizsettings.Values) []string {
	changed := []string{}
	for _, f := range bizsettings.Fields() {
		if b, a := f.Value(before), f.Value(after); b != a {
			changed = append(changed, fmt.Sprintf("%s: %d -> %d", f.Key, b, a))
		}
	}
	return changed
}
