package service

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/converter"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

type VRMUploadRepository interface {
	Summary(context.Context, uuid.UUID) (domain.Capacity, error)
	CreateUploaded(ctx context.Context, owner uuid.UUID, name, personality, modelPath string, meta domain.VRMMeta) (domain.Avatar, error)
	ModelKeyReferenced(ctx context.Context, key string) (bool, error)
}

// VRMStore is the part of storage.Store the service writes with.
type VRMStore interface {
	Upload(context.Context, io.ReadSeeker, string) (string, error)
	Delete(context.Context, string) error
}

// VRMUploads is the shared upload flow (docs/uploads.md) in the two calls this service makes. TakeStream, not
// Take: a VRM may be 100 MiB, and Take would hold all of it in memory.
type VRMUploads interface {
	Create(ctx context.Context, owner uuid.UUID, policy uploadgrant.Policy, input uploadgrant.TicketRequest) (uploadgrant.Ticket, error)
	TakeStream(ctx context.Context, owner uuid.UUID, policy uploadgrant.Policy, id uuid.UUID) (uploadgrant.Staged, error)
}

const vrmContentType = "model/gltf-binary"

// vrmUploadTTL is how long the presigned PUT stays valid: the file can be 100 MiB on a slow connection.
const vrmUploadTTL = 15 * time.Minute

// AvatarVRMService turns a ready-made VRM 1.0 into an inventory avatar. The file never passes through the API on
// its way in: the browser PUTs it to storage with a presigned request (CreateUpload), then CompleteUpload checks
// it as a stream, stores a copy under a key of its own and creates the avatar. Memory stays flat whatever the size.
type AvatarVRMService struct {
	repo     VRMUploadRepository
	store    VRMStore
	uploads  VRMUploads
	policy   uploadgrant.Policy
	now      func() time.Time
	validate func(r io.Reader, size, maxBytes int64) (converter.VRMInfo, error)
}

func NewAvatarVRMService(repo VRMUploadRepository, store VRMStore, uploads VRMUploads, cfg config.AvatarConversionConfig) *AvatarVRMService {
	return &AvatarVRMService{
		repo: repo, store: store, uploads: uploads, now: time.Now, validate: converter.ValidateVRMUpload,
		policy: uploadgrant.Policy{
			Purpose: uploadgrant.PurposeAvatarVRM,
			// The file is stored as it is, so the cap is the output cap, not the Avaturn input cap.
			MaxBytes: cfg.MaxOutputBytes,
			// Browsers report .vrm as nothing or as octet-stream; the client sends the type it signs.
			ContentTypes: []string{vrmContentType, "application/octet-stream"},
			TTL:          vrmUploadTTL,
			TooLarge:     apperror.New(apperror.CodeAvatarSourceTooLarge, "avatar VRM exceeds the upload limit"),
			Invalid: apperror.New(apperror.CodeAvatarVRMInvalid, "the file is empty or is not a binary VRM").
				WithDetails(map[string]string{"reason": converter.ReasonContainer}),
			Unavailable: apperror.New(apperror.CodeValidation, "This upload was not found or was already used. Upload the VRM again."),
		},
	}
}

// MaxBytes is the largest VRM an upload may be.
func (s *AvatarVRMService) MaxBytes() int64 { return s.policy.MaxBytes }

// CreateUpload issues a presigned PUT for one VRM of the declared type and size. It refuses a user whose
// inventory is full before any bytes are uploaded.
func (s *AvatarVRMService) CreateUpload(ctx context.Context, user authdomain.User, input uploadgrant.TicketRequest) (uploadgrant.Ticket, error) {
	if err := s.permitted(ctx, user); err != nil {
		return uploadgrant.Ticket{}, err
	}
	return s.uploads.Create(ctx, user.ID, s.policy, input)
}

// CompleteUpload reads the uploaded file as a stream, validates it as a VRM 1.0, keeps a copy under a key of its
// own and creates the avatar. The staging object is deleted whatever the outcome.
func (s *AvatarVRMService) CompleteUpload(ctx context.Context, user authdomain.User, id uuid.UUID, metadata domain.VRMCompleteInput) (domain.Avatar, error) {
	if err := s.permitted(ctx, user); err != nil {
		return domain.Avatar{}, err
	}
	if err := metadata.Validate(); err != nil {
		return domain.Avatar{}, err
	}
	staged, err := s.uploads.TakeStream(ctx, user.ID, s.policy, id)
	if err != nil {
		return domain.Avatar{}, err
	}
	defer func() { _ = staged.Close() }()

	done := logger.Start(ctx, "inventory.avatar_vrm_validate", logger.String("user_id", user.ID.String()))
	copied, checked, err := s.check(staged)
	done(err)
	if err != nil {
		return domain.Avatar{}, err
	}
	defer func() { _ = copied.Close(); _ = os.Remove(copied.Name()) }()

	key, err := s.store.Upload(ctx, copied, vrmContentType)
	if err != nil {
		return domain.Avatar{}, apperror.Wrap(apperror.CodeAvatarPersistenceFailed, "unable to store the uploaded avatar", err)
	}
	avatar, err := s.repo.CreateUploaded(ctx, user.ID, metadata.Name, metadata.Personality, key, vrmMetaOf(checked, s.now()))
	if err != nil {
		s.discardUnreferenced(context.WithoutCancel(ctx), key)
		var appErr *apperror.AppError
		if errors.As(err, &appErr) {
			return domain.Avatar{}, err
		}
		return domain.Avatar{}, apperror.Wrap(apperror.CodeAvatarPersistenceFailed, "unable to store the uploaded avatar", err)
	}
	logger.FromContext(ctx).Info("avatar uploaded",
		logger.Op("inventory.avatar_vrm_create"),
		logger.String("avatar_id", avatar.ID.String()),
		logger.String("user_id", user.ID.String()),
		zap.Int64("bytes", staged.Size),
		zap.Bool("lip_sync", checked.LipSync),
	)
	return avatar, nil
}

// discardUnreferenced deletes an uploaded object whose database step failed only when no asset stores its key.
func (s *AvatarVRMService) discardUnreferenced(ctx context.Context, key string) {
	referenced, err := s.repo.ModelKeyReferenced(ctx, key)
	if err != nil {
		logger.FromContext(ctx).Error("unable to check the uploaded avatar object; it was kept",
			logger.Op("inventory.avatar_vrm_cleanup"), logger.Cause(err))
		return
	}
	if referenced {
		return
	}
	if delErr := s.store.Delete(ctx, key); delErr != nil {
		logger.FromContext(ctx).Warn("uploaded avatar copy not deleted",
			logger.Op("inventory.avatar_vrm_create"),
			logger.String("key", key),
			logger.Cause(delErr),
		)
	}
}

func (s *AvatarVRMService) permitted(ctx context.Context, user authdomain.User) error {
	if err := authorize(user); err != nil {
		return err
	}
	capacity, err := s.repo.Summary(ctx, user.ID)
	if err != nil {
		return err
	}
	if capacity.IsFull {
		return apperror.New(apperror.CodeInventoryFull, "avatar inventory is full")
	}
	return nil
}

// check validates the stream while copying it to a temporary file, then copies the rest, so the whole file is
// kept for storing without ever being held in memory. The caller closes and removes the returned file.
func (s *AvatarVRMService) check(staged uploadgrant.Staged) (*os.File, converter.VRMInfo, error) {
	failed := func(err error) (*os.File, converter.VRMInfo, error) {
		return nil, converter.VRMInfo{}, apperror.Wrap(apperror.CodeAvatarPersistenceFailed, "unable to read the uploaded avatar", err)
	}
	file, err := os.CreateTemp("", "rolecue-avatar-vrm-")
	if err != nil {
		return failed(err)
	}
	discard := func() { _ = file.Close(); _ = os.Remove(file.Name()) }
	info, err := s.validate(io.TeeReader(staged.Body, file), staged.Size, s.policy.MaxBytes)
	var invalid *converter.VRMError
	if errors.As(err, &invalid) {
		discard()
		return nil, converter.VRMInfo{}, apperror.New(apperror.CodeAvatarVRMInvalid, invalid.Detail).WithDetails(map[string]string{"reason": invalid.Reason})
	}
	if err != nil {
		discard()
		return failed(err)
	}
	// The validator stops after the last thing it checks; the stored copy must be the whole file.
	if _, err := io.Copy(file, staged.Body); err != nil {
		discard()
		return failed(err)
	}
	if end, err := file.Seek(0, io.SeekCurrent); err != nil || end != staged.Size {
		discard()
		return failed(fmt.Errorf("copied %d of %d bytes: %v", end, staged.Size, err))
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		discard()
		return failed(err)
	}
	return file, info, nil
}

// vrmMetaOf is the stored meta: what the file says about itself plus the owner's rights confirmation. A model
// whose licence reserves it for its author is confirmed with the authorship statement, any other with the
// right-to-use statement; the form shows the same one because it reads the same field.
func vrmMetaOf(info converter.VRMInfo, at time.Time) domain.VRMMeta {
	wording := domain.RightsRightToUse
	if info.AvatarPermission == "onlyAuthor" {
		wording = domain.RightsAuthor
	}
	at = at.UTC()
	return domain.VRMMeta{
		SpecVersion: info.SpecVersion, Name: info.Name, Authors: info.Authors, CopyrightInformation: info.CopyrightInformation,
		LicenseURL: info.LicenseURL, AvatarPermission: info.AvatarPermission, CommercialUsage: info.CommercialUsage,
		CreditNotation: info.CreditNotation, Modification: info.Modification, AllowRedistribution: info.AllowRedistribution,
		LipSync: info.LipSync, Triangles: info.Triangles, Textures: info.Textures,
		RightsConfirmation: wording, RightsConfirmedAt: &at,
	}
}
