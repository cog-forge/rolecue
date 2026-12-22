package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	roadmapdomain "github.com/cog-forge/rolecue/api/internal/features/roadmap/domain"
	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type deadlineWriter struct {
	*httptest.ResponseRecorder
	deadline time.Time
	err      error
}

func (w *deadlineWriter) SetWriteDeadline(deadline time.Time) error {
	w.deadline = deadline
	return w.err
}

type deadlineService struct {
	RoleProfileService
	called bool
}

func (s *deadlineService) Analyze(context.Context, uuid.UUID, string, uuid.UUID) (domain.RoleProfile, error) {
	s.called = true
	return domain.RoleProfile{}, nil
}
func (s *deadlineService) Confirm(context.Context, uuid.UUID, string, uuid.UUID) (domain.RoleProfile, error) {
	s.called = true
	return domain.RoleProfile{}, nil
}
func (s *deadlineService) Get(context.Context, uuid.UUID, string, uuid.UUID) (domain.RoleProfile, error) {
	s.called = true
	return domain.RoleProfile{}, nil
}

type deadlineDocuments struct {
	DocumentService
	called bool
}

func (s *deadlineDocuments) Complete(context.Context, uuid.UUID, string, uuid.UUID) (domain.RoleProfile, error) {
	s.called = true
	return domain.RoleProfile{}, nil
}

func TestRoleProfileWriteDeadline(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, operation := range []string{"analyze", "confirm", "complete", "get"} {
		t.Run(operation, func(t *testing.T) {
			service := &deadlineService{}
			documents := &deadlineDocuments{}
			h := NewRoleProfileHandler(service, documents)
			r := gin.New()
			r.Use(func(c *gin.Context) {
				c.Set("auth.middleware.currentUser", authdomain.User{ID: uuid.New(), Role: "candidate"})
			})
			handle := h.Get
			if operation == "analyze" {
				handle = h.Analyze
			}
			if operation == "confirm" {
				handle = h.Confirm
			}
			if operation == "complete" {
				handle = h.CompleteUpload
			}
			r.POST("/:id", handle)
			w := &deadlineWriter{ResponseRecorder: httptest.NewRecorder()}
			start := time.Now()
			r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/"+uuid.NewString(), nil))
			end := time.Now()
			if (!service.called && !documents.called) || w.Code != http.StatusOK {
				t.Fatalf("called=%t status=%d", service.called, w.Code)
			}
			if operation == "get" {
				if !w.deadline.IsZero() {
					t.Fatal("extended ordinary route deadline")
				}
				return
			}
			timeout := 75 * time.Second
			if operation == "complete" {
				timeout = 50 * time.Second
			}
			if operation == "confirm" {
				timeout = roadmapWriteDeadline
			}
			if w.deadline.Before(start.Add(timeout)) || w.deadline.After(end.Add(timeout)) {
				t.Fatalf("deadline %v outside request window + %v", w.deadline, timeout)
			}
		})
	}
}
func TestRoleProfileWriteDeadlineFailure(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service := &deadlineService{}
	h := NewRoleProfileHandler(service, nil)
	r := gin.New()
	r.POST("/:id", func(c *gin.Context) {
		c.Set("auth.middleware.currentUser", authdomain.User{ID: uuid.New(), Role: "candidate"})
		h.Analyze(c)
	})
	w := &deadlineWriter{ResponseRecorder: httptest.NewRecorder(), err: errors.New("closed connection")}
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/"+uuid.NewString(), nil))
	if service.called || w.Code != http.StatusInternalServerError {
		t.Fatalf("called=%t status=%d", service.called, w.Code)
	}
}

type confirmationService struct {
	RoleProfileService
	err error
}

func (s confirmationService) Confirm(ctx context.Context, _ uuid.UUID, _ string, id uuid.UUID) (domain.RoleProfile, error) {
	roadmapdomain.ReportPreparationProgress(ctx, roadmapdomain.PreparingTopics)
	if s.err != nil {
		return domain.RoleProfile{}, s.err
	}
	roadmapdomain.ReportPreparationProgress(ctx, roadmapdomain.PreparingQuestions)
	roadmapdomain.ReportPreparationProgress(ctx, roadmapdomain.PublishingRoadmap)
	return domain.RoleProfile{ID: id, Status: domain.Confirmed}, nil
}

func TestRoleProfileConfirmationStreamsProgressAndResult(t *testing.T) {
	for _, tt := range []struct {
		name   string
		err    error
		status int
		phases []roadmapdomain.PreparationPhase
	}{
		{"ready", nil, http.StatusOK, []roadmapdomain.PreparationPhase{
			roadmapdomain.PreparingTopics, roadmapdomain.PreparingQuestions, roadmapdomain.PublishingRoadmap,
		}},
		{"conflict", apperror.New(apperror.CodeRoadmapGenerating, "Already preparing"), http.StatusConflict,
			[]roadmapdomain.PreparationPhase{roadmapdomain.PreparingTopics}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			h := NewRoleProfileHandler(confirmationService{err: tt.err}, nil)
			r := gin.New()
			r.POST("/:id", func(c *gin.Context) {
				c.Set("auth.middleware.currentUser", authdomain.User{ID: uuid.New(), Role: "candidate"})
				h.Confirm(c)
			})
			w := &deadlineWriter{ResponseRecorder: httptest.NewRecorder()}
			req := httptest.NewRequest(http.MethodPost, "/"+uuid.NewString(), nil)
			req.Header.Set("Accept", roleConfirmationStream)
			r.ServeHTTP(w, req)
			if w.Code != http.StatusOK || !w.Flushed || w.Header().Get("Content-Type") != roleConfirmationStream {
				t.Fatalf("expected flushed event stream, got %d with %v", w.Code, w.Header())
			}
			frames := strings.Split(strings.TrimSpace(w.Body.String()), "\n\n")
			if len(frames) != len(tt.phases)+1 {
				t.Fatalf("unexpected frames: %v", frames)
			}
			for i, frame := range frames {
				var event roleConfirmationEvent
				if err := json.Unmarshal([]byte(strings.TrimPrefix(frame, "data: ")), &event); err != nil {
					t.Fatal(err)
				}
				if i < len(tt.phases) {
					if event.Phase != tt.phases[i] || event.Result != nil {
						t.Fatalf("frame %d: %s", i, frame)
					}
					continue
				}
				if event.Status != tt.status || event.Result == nil || event.Result.Success != (tt.err == nil) {
					t.Fatalf("unexpected final frame: %s", frame)
				}
			}
		})
	}
}

type detachedService struct {
	RoleProfileService
	finished *bool
}

func (s detachedService) Confirm(ctx context.Context, _ uuid.UUID, _ string, id uuid.UUID) (domain.RoleProfile, error) {
	roadmapdomain.ReportPreparationProgress(ctx, roadmapdomain.PreparingTopics)
	if ctx.Err() != nil {
		return domain.RoleProfile{}, ctx.Err()
	}
	if _, ok := ctx.Deadline(); !ok {
		return domain.RoleProfile{}, errors.New("confirmation has no deadline")
	}
	*s.finished = true
	return domain.RoleProfile{ID: id, Status: domain.Confirmed}, nil
}

// U25: a closed or reloaded tab must not cancel the roadmap generation half way.
func TestRoleProfileConfirmationOutlivesTheClient(t *testing.T) {
	for _, accept := range []string{roleConfirmationStream, "application/json"} {
		t.Run(accept, func(t *testing.T) {
			finished := false
			h := NewRoleProfileHandler(detachedService{finished: &finished}, nil)
			r := gin.New()
			r.POST("/:id", func(c *gin.Context) {
				c.Set("auth.middleware.currentUser", authdomain.User{ID: uuid.New(), Role: "candidate"})
				h.Confirm(c)
			})
			client, leave := context.WithCancel(context.Background())
			leave()
			req := httptest.NewRequest(http.MethodPost, "/"+uuid.NewString(), nil).WithContext(client)
			req.Header.Set("Accept", accept)
			w := &deadlineWriter{ResponseRecorder: httptest.NewRecorder()}
			r.ServeHTTP(w, req)
			if !finished {
				t.Fatal("confirmation was cancelled with the client")
			}
			if accept == roleConfirmationStream && strings.TrimSpace(w.Body.String()) != "" {
				t.Fatalf("events written after the client left: %q", w.Body.String())
			}
		})
	}
}
