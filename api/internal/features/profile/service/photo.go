package service

import (
	"bytes"
	"context"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/profile/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	_ "golang.org/x/image/webp"
)

const (
	maxPhotoBytes     = 5 << 20
	maxPhotoDimension = 4096
	photoUploadTTL    = 5 * time.Minute
)

type photoStore interface {
	Download(context.Context, string) (storage.Object, error)
	Upload(context.Context, io.ReadSeeker, string) (string, error)
	Delete(context.Context, string) error
}

type photoRepository interface {
	OwnsProfilePhoto(context.Context, uuid.UUID, uuid.UUID) (bool, error)
	UpdatePhoto(context.Context, uuid.UUID, string, domain.Patch, uuid.UUID, time.Time) (domain.Profile, uuid.UUID, error)
}

// photoUploads is the shared upload flow. The photo reads the upload without taking it: the grant is
// consumed in the same transaction as the profile PATCH (UpdatePhoto).
type photoUploads interface {
	Create(context.Context, uuid.UUID, uploadgrant.Policy, uploadgrant.TicketRequest) (uploadgrant.Ticket, error)
	Read(context.Context, uuid.UUID, uploadgrant.Policy, uuid.UUID) (uploadgrant.Upload, error)
}

func WithPhotoUploads(repo photoRepository, store photoStore, uploads photoUploads) Option {
	return func(s *Service) {
		s.photos = repo
		s.photoStore = store
		s.photoUploads = uploads
	}
}

var photoPolicy = uploadgrant.Policy{
	Purpose:      uploadgrant.PurposeProfilePhoto,
	MaxBytes:     maxPhotoBytes,
	ContentTypes: []string{"image/jpeg", "image/png", "image/webp"},
	TTL:          photoUploadTTL,
	TooLarge:     invalidPhoto(),
	Invalid:      invalidPhoto(),
	Unavailable:  domain.ErrPhotoUploadUnavailable,
}

func validPhotoType(contentType string) bool {
	switch contentType {
	case "image/jpeg", "image/png", "image/webp":
		return true
	default:
		return false
	}
}

func invalidPhoto() error {
	return apperror.New(apperror.CodeInvalidProfilePhoto, "Choose a valid JPEG, PNG, or WebP up to 5 MiB and 4096 × 4096 pixels.")
}

func photoStorageError(err error) error {
	return apperror.Wrap(apperror.CodeInternal, "Could not access profile photo storage.", err)
}

func (s *Service) CreatePhotoUpload(ctx context.Context, owner uuid.UUID, input domain.PhotoUploadRequest) (domain.PhotoUpload, error) {
	if !validPhotoType(input.ContentType) || input.SizeBytes <= 0 || input.SizeBytes > maxPhotoBytes {
		return domain.PhotoUpload{}, invalidPhoto()
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	ticket, err := s.photoUploads.Create(ctx, owner, photoPolicy, uploadgrant.TicketRequest{ContentType: input.ContentType, SizeBytes: input.SizeBytes})
	if err != nil {
		return domain.PhotoUpload{}, err
	}
	return domain.PhotoUpload{UploadID: ticket.UploadID, Request: ticket.Request}, nil
}

func (s *Service) attachPhoto(ctx context.Context, owner uuid.UUID, role string, patch domain.Patch) (domain.Profile, error) {
	if patch.PhotoUploadID.Value == nil || s.photos == nil {
		return domain.Profile{}, domain.ErrPhotoUploadUnavailable
	}
	grant, err := uuid.Parse(*patch.PhotoUploadID.Value)
	if err != nil || grant == uuid.Nil {
		return domain.Profile{}, domain.ErrPhotoUploadUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	// UpdatePhoto consumes the grant only if it is still inside the upload window.
	issuedAfter := time.Now().Add(-2 * photoUploadTTL)
	upload, err := s.photoUploads.Read(ctx, owner, photoPolicy, grant)
	if err != nil {
		return domain.Profile{}, err
	}
	data, err := verifiedPhoto(upload.Data, upload.ContentType)
	if err != nil {
		return domain.Profile{}, err
	}
	// The client can still overwrite the staging object while its PUT is valid.
	// Publish the verified bytes under a fresh server-only key.
	stored, err := s.photoStore.Upload(ctx, bytes.NewReader(data), upload.ContentType)
	if err != nil {
		return domain.Profile{}, photoStorageError(err)
	}
	key, err := uuid.Parse(stored)
	if err != nil {
		return domain.Profile{}, photoStorageError(err)
	}
	path := domain.PhotoPath(owner, key)
	patch.Image = domain.StringChange{Present: true, Value: &path}
	patch.PhotoObjectKey = key
	return s.replacePhoto(ctx, owner, role, patch, grant, key, issuedAfter)
}

// verifiedPhoto checks the bytes the upload flow read (type, size and length are checked there): the
// sniffed type must be the declared one and the image must decode within the pixel limit.
func verifiedPhoto(data []byte, contentType string) ([]byte, error) {
	if !validPhotoType(contentType) || len(data) == 0 || len(data) > maxPhotoBytes || http.DetectContentType(data) != contentType {
		return nil, invalidPhoto()
	}
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width <= 0 || config.Height <= 0 || config.Width > maxPhotoDimension || config.Height > maxPhotoDimension {
		return nil, invalidPhoto()
	}
	if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
		return nil, invalidPhoto()
	}
	return data, nil
}

func (s *Service) replacePhoto(ctx context.Context, owner uuid.UUID, role string, patch domain.Patch, grant, key uuid.UUID, issuedAfter time.Time) (domain.Profile, error) {
	updated, previous, err := s.photos.UpdatePhoto(ctx, owner, role, patch, grant, issuedAfter)
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	if err != nil {
		if updated.ID == uuid.Nil {
			s.deletePhoto(cleanup, key)
		}
		return domain.Profile{}, err
	}
	s.deletePhoto(cleanup, previous)
	s.deletePhoto(cleanup, grant)
	return updated, nil
}

func (s *Service) ReadPhoto(ctx context.Context, owner, key uuid.UUID) (storage.Object, error) {
	found, err := s.photos.OwnsProfilePhoto(ctx, owner, key)
	if err != nil {
		return storage.Object{}, err
	}
	notFound := apperror.New(apperror.CodeAccountNotFound, "profile photo not found")
	if !found {
		return storage.Object{}, notFound
	}
	object, err := s.photoStore.Download(ctx, key.String())
	if errors.Is(err, storage.ErrNotFound) {
		return storage.Object{}, notFound
	}
	if err != nil {
		return storage.Object{}, photoStorageError(err)
	}
	if !validPhotoType(object.ContentType) || object.Size <= 0 || object.Size > maxPhotoBytes {
		_ = object.Body.Close()
		return storage.Object{}, notFound
	}
	return object, nil
}

func (s *Service) deletePhoto(ctx context.Context, key uuid.UUID) bool {
	if key == uuid.Nil {
		return true
	}
	if err := s.photoStore.Delete(ctx, key.String()); err != nil && !errors.Is(err, storage.ErrNotFound) {
		logger.FromContext(ctx).Warn("could not delete profile photo object", logger.String("key", key.String()), logger.Error(err))
		return false
	}
	return true
}
