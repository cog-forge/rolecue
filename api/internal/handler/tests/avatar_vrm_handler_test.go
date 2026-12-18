package tests

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/domain"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type fakeVRMUploads struct {
	ticketInput uploadgrant.TicketRequest
	completed   uuid.UUID
	metadata    domain.VRMCompleteInput
	err         error
}

func (f *fakeVRMUploads) CreateUpload(_ context.Context, _ authdomain.User, in uploadgrant.TicketRequest) (uploadgrant.Ticket, error) {
	f.ticketInput = in
	return uploadgrant.Ticket{UploadID: uuid.New()}, f.err
}

func (f *fakeVRMUploads) CompleteUpload(_ context.Context, _ authdomain.User, id uuid.UUID, in domain.VRMCompleteInput) (domain.Avatar, error) {
	f.completed, f.metadata = id, in
	return domain.Avatar{ID: uuid.New(), Name: in.Name, Source: domain.SourceUploaded}, f.err
}

func vrmRouter(role string, uploads *fakeVRMUploads) *gin.Engine {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(func(c *gin.Context) { setUser(c, authdomain.User{ID: uuid.New(), Role: role, EmailVerified: true}) })
	h := handler.NewAvatarCreateHandler(nil, 1024, time.Second).WithVRM(uploads)
	router.POST("/inventory/avatars/vrm-uploads", h.CreateVRMUpload)
	router.POST("/inventory/avatars/vrm-uploads/:uploadId/complete", h.CompleteVRMUpload)
	return router
}

func postJSON(router *gin.Engine, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequestWithContext(context.Background(), http.MethodPost, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec
}

func TestVRMTicketPassesTheDeclaredFileOn(t *testing.T) {
	uploads := &fakeVRMUploads{}
	rec := postJSON(vrmRouter("candidate", uploads), "/inventory/avatars/vrm-uploads", `{"content_type":"model/gltf-binary","size_bytes":2048}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body)
	}
	if uploads.ticketInput.ContentType != "model/gltf-binary" || uploads.ticketInput.SizeBytes != 2048 {
		t.Fatalf("input = %+v", uploads.ticketInput)
	}
}

func TestVRMCompleteReadsTheIdAndMetadata(t *testing.T) {
	uploads := &fakeVRMUploads{}
	id := uuid.New()
	rec := postJSON(vrmRouter("recruiter", uploads), "/inventory/avatars/vrm-uploads/"+id.String()+"/complete", `{"name":"Mia","personality":"Calm","rights_confirmed":true}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body)
	}
	if uploads.completed != id || uploads.metadata.Name != "Mia" || uploads.metadata.Personality != "Calm" || !uploads.metadata.RightsConfirmed {
		t.Fatalf("completed %s with %+v", uploads.completed, uploads.metadata)
	}
}

// A role that cannot own avatars learns nothing about upload ids: the role is checked before the path.
func TestVRMCompleteChecksTheRoleBeforeThePath(t *testing.T) {
	uploads := &fakeVRMUploads{}
	router := vrmRouter("admin", uploads)
	for _, path := range []string{"/inventory/avatars/vrm-uploads/not-a-uuid/complete", "/inventory/avatars/vrm-uploads/" + uuid.NewString() + "/complete"} {
		rec := postJSON(router, path, `{"name":"Mia","personality":"Calm"}`)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("%s: status = %d, want 403", path, rec.Code)
		}
	}
	if uploads.completed != uuid.Nil {
		t.Fatal("a forbidden role reached the service")
	}
}

func TestVRMCompleteRejectsBadRequests(t *testing.T) {
	router := vrmRouter("candidate", &fakeVRMUploads{})
	id := uuid.NewString()
	cases := map[string]string{
		"/inventory/avatars/vrm-uploads/not-a-uuid/complete": `{"name":"Mia","personality":"Calm"}`,
		"/inventory/avatars/vrm-uploads/" + id + "/complete": `{"name":"Mia","personality":"Calm","extra":1}`,
	}
	for path, body := range cases {
		if rec := postJSON(router, path, body); rec.Code != http.StatusBadRequest {
			t.Fatalf("%s %s: status = %d, want 400", path, body, rec.Code)
		}
	}
}

func TestVRMInvalidFileIsAnUnprocessableEntityWithAReason(t *testing.T) {
	uploads := &fakeVRMUploads{err: apperror.New(apperror.CodeAvatarVRMInvalid, "VRM 0.x is not supported").WithDetails(map[string]string{"reason": "vrm0_unsupported"})}
	rec := postJSON(vrmRouter("candidate", uploads), "/inventory/avatars/vrm-uploads/"+uuid.NewString()+"/complete", `{"name":"Mia","personality":"Calm"}`)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("status = %d", rec.Code)
	}
	var body struct {
		Error struct {
			Code    string            `json:"code"`
			Details map[string]string `json:"details"`
		} `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Error.Code != "AVATAR_VRM_INVALID" || body.Error.Details["reason"] != "vrm0_unsupported" {
		t.Fatalf("error = %+v", body.Error)
	}
}
