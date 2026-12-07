package service_test

import (
	"bytes"
	"context"
	"errors"
	"io"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/marketplace/domain"
	"github.com/cog-forge/rolecue/api/internal/features/marketplace/service"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type previewRepo struct {
	service.Repository
	listing   domain.Listing
	found     bool
	avatar    uuid.UUID
	hasAvatar bool
}

func (r previewRepo) EnsureUser(context.Context, uuid.UUID) error { return nil }
func (r previewRepo) Get(context.Context, uuid.UUID) (domain.Listing, bool, error) {
	return r.listing, r.found, nil
}

func (r previewRepo) SellerAvatarForAsset(_ context.Context, seller, asset uuid.UUID) (uuid.UUID, bool, error) {
	return r.avatar, r.hasAvatar && seller == r.listing.SellerID && asset == r.listing.AssetID, nil
}

type previewWriter struct {
	key, contentType string
	body             []byte
	calls            int
	err              error
}

func (w *previewWriter) PutAt(_ context.Context, key string, body io.ReadSeeker, contentType string) error {
	w.calls++
	w.key, w.contentType = key, contentType
	w.body, _ = io.ReadAll(body)
	return w.err
}

// webp builds the smallest byte string that looks like a WebP file: RIFF, size, WEBP, a VP8 chunk.
func webp(extra int) []byte {
	return append([]byte("RIFF\x1a\x00\x00\x00WEBPVP8 \x0e\x00\x00\x00"), make([]byte, 14+extra)...)
}

func previewService(t *testing.T, seller uuid.UUID, found bool) (*service.Service, *previewWriter, domain.Listing) {
	t.Helper()
	listing := domain.Listing{ID: uuid.New(), SellerID: seller, AssetID: uuid.New()}
	writer := &previewWriter{}
	svc := service.New(previewRepo{listing: listing, found: found}, nil)
	svc.SetPreviewWriter(writer)
	return svc, writer, listing
}

func TestSavePreviewWritesTheConventionKey(t *testing.T) {
	seller := uuid.New()
	svc, writer, listing := previewService(t, seller, true)
	image := webp(0)
	if err := svc.SavePreview(context.Background(), seller, listing.ID, image); err != nil {
		t.Fatal(err)
	}
	if writer.key != domain.PreviewKey(listing.AssetID) || writer.contentType != "image/webp" || !bytes.Equal(writer.body, image) {
		t.Fatalf("wrote %q as %q with %d bytes", writer.key, writer.contentType, len(writer.body))
	}
}

func TestSavePreviewIsForTheSellerOnly(t *testing.T) {
	svc, writer, listing := previewService(t, uuid.New(), true)
	err := svc.SavePreview(context.Background(), uuid.New(), listing.ID, webp(0))
	if !apperror.IsCode(err, apperror.CodeMarketplaceListingNotFound) {
		t.Fatalf("another user got %v", err)
	}
	if writer.calls != 0 {
		t.Fatal("someone else's listing was written")
	}
	svc, writer, listing = previewService(t, uuid.New(), false)
	if err := svc.SavePreview(context.Background(), listing.SellerID, listing.ID, webp(0)); !apperror.IsCode(err, apperror.CodeMarketplaceListingNotFound) || writer.calls != 0 {
		t.Fatalf("missing listing: %v, %d writes", err, writer.calls)
	}
}

func TestSavePreviewRejectsWhatIsNotASmallWebP(t *testing.T) {
	seller := uuid.New()
	cases := map[string][]byte{
		"empty":     nil,
		"png":       append([]byte("\x89PNG\r\n\x1a\n"), make([]byte, 40)...),
		"riff wav":  append([]byte("RIFF\x1a\x00\x00\x00WAVEfmt "), make([]byte, 30)...),
		"truncated": []byte("RIFF\x04\x00\x00\x00WEBP"),
		"too large": webp(domain.MaxPreviewBytes),
	}
	for name, image := range cases {
		svc, writer, listing := previewService(t, seller, true)
		err := svc.SavePreview(context.Background(), seller, listing.ID, image)
		if !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("%s: want a validation error, got %v", name, err)
		}
		if writer.calls != 0 {
			t.Errorf("%s: invalid image reached storage", name)
		}
	}
}

func TestSavePreviewReportsStorageFailureAsUnavailable(t *testing.T) {
	seller := uuid.New()
	svc, writer, listing := previewService(t, seller, true)
	writer.err = errors.New("storage down")
	if err := svc.SavePreview(context.Background(), seller, listing.ID, webp(0)); !apperror.IsCode(err, apperror.CodeInternal) {
		t.Fatalf("want an internal error, got %v", err)
	}
	unset := service.New(previewRepo{listing: listing, found: true}, nil)
	if err := unset.SavePreview(context.Background(), seller, listing.ID, webp(0)); !apperror.IsCode(err, apperror.CodeInternal) {
		t.Fatalf("a service without storage must fail closed, got %v", err)
	}
}

func TestPreviewSourceAvatarNamesTheSellersOwnAvatar(t *testing.T) {
	seller, avatar := uuid.New(), uuid.New()
	listing := domain.Listing{ID: uuid.New(), SellerID: seller, AssetID: uuid.New()}
	svc := service.New(previewRepo{listing: listing, found: true, avatar: avatar, hasAvatar: true}, nil)
	got, err := svc.PreviewSourceAvatar(context.Background(), seller, listing.ID)
	if err != nil || got != avatar {
		t.Fatalf("got %v, %v", got, err)
	}
	if _, err := svc.PreviewSourceAvatar(context.Background(), uuid.New(), listing.ID); !apperror.IsCode(err, apperror.CodeMarketplaceListingNotFound) {
		t.Fatalf("another user got %v", err)
	}
	gone := service.New(previewRepo{listing: listing, found: true}, nil)
	if _, err := gone.PreviewSourceAvatar(context.Background(), seller, listing.ID); !apperror.IsCode(err, apperror.CodeMarketplaceListingNotFound) {
		t.Fatalf("a seller without the avatar got %v", err)
	}
}
