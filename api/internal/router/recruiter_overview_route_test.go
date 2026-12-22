package router

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	overviewdomain "github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/domain"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

type recruiterOverviewStub struct {
	reached bool
	caller  uuid.UUID
	days    int
}

func (s *recruiterOverviewStub) Get(_ context.Context, id uuid.UUID, _ string, days int) (overviewdomain.RecruiterOverview, error) {
	s.reached, s.caller, s.days = true, id, days
	return overviewdomain.RecruiterOverview{TopPostings: []overviewdomain.RecruiterTopPosting{}}, nil
}

func (s *recruiterOverviewStub) GetRange(_ context.Context, id uuid.UUID, _ string, _, _ time.Time) (overviewdomain.RecruiterOverview, error) {
	s.reached, s.caller = true, id
	return overviewdomain.RecruiterOverview{TopPostings: []overviewdomain.RecruiterTopPosting{}}, nil
}

// GET /recruiter/overview is for Recruiters: other roles and anonymous callers never reach the handler,
// a Recruiter does, and the service is asked about the caller and nobody else.
func TestRecruiterOverviewRouteIsForRecruitersOnly(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const origin = "http://localhost:3000"
	for _, tc := range []struct {
		name    string
		role    string
		query   string
		authErr error
		want    int
		reached bool
	}{
		{"unauthenticated", "", "", authdomain.ErrInvalidSession, http.StatusUnauthorized, false},
		{"candidate", "candidate", "", nil, http.StatusForbidden, false},
		{"admin", "admin", "", nil, http.StatusForbidden, false},
		{"recruiter", "recruiter", "", nil, http.StatusOK, true},
		{"recruiter 90 days", "recruiter", "?days=90", nil, http.StatusOK, true},
		{"recruiter bad window", "recruiter", "?days=14", nil, http.StatusBadRequest, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			user := authdomain.User{ID: uuid.New(), Role: tc.role, EmailVerified: true, OnboardingRoleSelected: true, OnboardingCompleted: true}
			stub := &recruiterOverviewStub{}
			cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{origin}}}
			r := NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(routerAuth{user: user, err: tc.authErr}),
				handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
				handler.NewWalletHandler(&routerWallet{}), handler.NewQuestionBankHandler(nil, time.Minute),
				&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{},
				&handler.InterviewHandlers{}).WithRecruiterOverviewHandler(handler.NewRecruiterOverviewHandler(stub)).Setup()

			req := httptest.NewRequest(http.MethodGet, "/recruiter/overview"+tc.query, nil)
			req.Header.Set("Origin", origin)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code != tc.want || stub.reached != tc.reached {
				t.Fatalf("GET /recruiter/overview%s as %s: status = %d reached = %v, want %d / %v", tc.query, tc.name, w.Code, stub.reached, tc.want, tc.reached)
			}
			if tc.reached && stub.caller != user.ID {
				t.Fatalf("the service was asked about %s, not the caller %s", stub.caller, user.ID)
			}
		})
	}
}
