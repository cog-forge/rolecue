package handler

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/marketplace/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// previewSpy records what the preview routes pass to the service; every other method panics through the nil
// embedded interface, which proves the routes call nothing else.
type previewSpy struct {
	MarketplaceService
	calls  int
	seller uuid.UUID
	id     uuid.UUID
	image  []byte
	avatar uuid.UUID
	err    error
}

func (s *previewSpy) SavePreview(_ context.Context, seller, id uuid.UUID, image []byte) error {
	s.calls++
	s.seller, s.id, s.image = seller, id, image
	return s.err
}

func (s *previewSpy) PreviewSourceAvatar(_ context.Context, seller, id uuid.UUID) (uuid.UUID, error) {
	s.calls++
	s.seller, s.id = seller, id
	return s.avatar, s.err
}

func previewRouter(user authdomain.User, svc MarketplaceService) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	auth := middleware.RequireAuth(onboardingSession{user}, config.CORSConfig{AllowOrigins: []string{"http://localhost:3000"}})
	h := NewMarketplaceHandler(svc)
	r.PUT("/marketplace/my-listings/:id/preview", auth, h.SaveMyListingPreview)
	r.GET("/marketplace/my-listings/:id/preview-source", auth, h.MyListingPreviewSource)
	return r
}

func previewPut(r *gin.Engine, id uuid.UUID, contentType string, body []byte) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPut, "/marketplace/my-listings/"+id.String()+"/preview", bytes.NewReader(body))
	req.Header.Set("Origin", "http://localhost:3000")
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestSaveMyListingPreviewPassesTheSellerAndTheBytes(t *testing.T) {
	user := authdomain.User{ID: uuid.New(), Role: "candidate"}
	spy := &previewSpy{}
	id := uuid.New()
	image := []byte("RIFF....WEBPVP8 body")
	w := previewPut(previewRouter(user, spy), id, "image/webp", image)
	if w.Code != http.StatusNoContent || w.Body.Len() != 0 {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}
	if spy.calls != 1 || spy.seller != user.ID || spy.id != id || !bytes.Equal(spy.image, image) {
		t.Fatalf("service call = %+v", spy)
	}
}

func TestSaveMyListingPreviewRefusesOtherContentTypesAndOversizedBodies(t *testing.T) {
	user := authdomain.User{ID: uuid.New(), Role: "candidate"}
	for name, tc := range map[string]struct {
		contentType string
		body        []byte
	}{
		"no content type": {"", []byte("x")},
		"json":            {"application/json", []byte("{}")},
		"png":             {"image/png", []byte("x")},
		"too large":       {"image/webp", make([]byte, domain.MaxPreviewBytes+1)},
	} {
		spy := &previewSpy{}
		w := previewPut(previewRouter(user, spy), uuid.New(), tc.contentType, tc.body)
		if w.Code != http.StatusBadRequest && w.Code != http.StatusUnprocessableEntity {
			t.Errorf("%s: status=%d body=%s", name, w.Code, w.Body.String())
		}
		if spy.calls != 0 {
			t.Errorf("%s: the service was called", name)
		}
	}
}

func TestSaveMyListingPreviewAcceptsTheLimitExactly(t *testing.T) {
	user := authdomain.User{ID: uuid.New(), Role: "candidate"}
	spy := &previewSpy{}
	w := previewPut(previewRouter(user, spy), uuid.New(), "image/webp", make([]byte, domain.MaxPreviewBytes))
	if w.Code != http.StatusNoContent || len(spy.image) != domain.MaxPreviewBytes {
		t.Fatalf("status=%d read=%d bytes", w.Code, len(spy.image))
	}
}

func TestSaveMyListingPreviewShowsServiceErrors(t *testing.T) {
	user := authdomain.User{ID: uuid.New(), Role: "candidate"}
	spy := &previewSpy{err: apperror.New(apperror.CodeMarketplaceListingNotFound, "listing not found")}
	if w := previewPut(previewRouter(user, spy), uuid.New(), "image/webp", []byte("x")); w.Code != http.StatusNotFound {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}
}

func TestSaveMyListingPreviewRejectsABadListingID(t *testing.T) {
	user := authdomain.User{ID: uuid.New(), Role: "candidate"}
	spy := &previewSpy{}
	req := httptest.NewRequest(http.MethodPut, "/marketplace/my-listings/not-a-uuid/preview", bytes.NewReader([]byte("x")))
	req.Header.Set("Origin", "http://localhost:3000")
	req.Header.Set("Content-Type", "image/webp")
	w := httptest.NewRecorder()
	previewRouter(user, spy).ServeHTTP(w, req)
	if w.Code == http.StatusNoContent || spy.calls != 0 {
		t.Fatalf("status=%d calls=%d", w.Code, spy.calls)
	}
}

func TestMyListingPreviewSourceNamesTheAvatar(t *testing.T) {
	user := authdomain.User{ID: uuid.New(), Role: "candidate"}
	avatar := uuid.New()
	spy := &previewSpy{avatar: avatar}
	id := uuid.New()
	req := httptest.NewRequest(http.MethodGet, "/marketplace/my-listings/"+id.String()+"/preview-source", nil)
	w := httptest.NewRecorder()
	previewRouter(user, spy).ServeHTTP(w, req)
	if w.Code != http.StatusOK || !bytes.Contains(w.Body.Bytes(), []byte(`"avatar_id":"`+avatar.String()+`"`)) {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}
	if spy.seller != user.ID || spy.id != id {
		t.Fatalf("service call = %+v", spy)
	}
}
