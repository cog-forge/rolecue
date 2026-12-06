package router

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/hiringadvice/domain"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

type hiringAdviceStub struct {
	gets, generates int
	caller          uuid.UUID
	posting, app    uuid.UUID
}

func (s *hiringAdviceStub) Get(_ context.Context, id uuid.UUID, role string, postingID, applicationID uuid.UUID) (domain.State, error) {
	s.gets++
	s.caller, s.posting, s.app = id, postingID, applicationID
	if role != "recruiter" {
		return domain.State{}, apperror.New(apperror.CodeForbidden, "only recruiters")
	}
	return domain.State{Available: true}, nil
}

func (s *hiringAdviceStub) Generate(_ context.Context, id uuid.UUID, role string, postingID, applicationID uuid.UUID) (domain.Advice, error) {
	s.generates++
	s.caller, s.posting, s.app = id, postingID, applicationID
	if role != "recruiter" {
		return domain.Advice{}, apperror.New(apperror.CodeForbidden, "only recruiters")
	}
	return domain.Advice{ApplicationID: applicationID, Verdict: domain.VerdictHire, Strengths: []string{}, Concerns: []string{}, Source: domain.SourceAI}, nil
}

// The AI advice routes need a session. A non-Recruiter is refused by the service (the route carries no
// RequireRole, like the decision, so a stranger's posting answers 404 from the service), and the service is
// asked about the caller and the two IDs of the path.
func TestHiringAdviceRoutesNeedASessionAndPassTheCallerAndTheIDs(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const origin = "http://localhost:3000"
	postingID, applicationID := uuid.New(), uuid.New()
	path := "/job-postings/" + postingID.String() + "/applications/" + applicationID.String() + "/ai-advice"
	for _, tc := range []struct {
		name, method, path, role string
		authErr                  error
		want                     int
		reached                  bool
	}{
		{"get without a session", http.MethodGet, path, "", authdomain.ErrInvalidSession, http.StatusUnauthorized, false},
		{"post without a session", http.MethodPost, path, "", authdomain.ErrInvalidSession, http.StatusUnauthorized, false},
		{"get as a candidate", http.MethodGet, path, "candidate", nil, http.StatusForbidden, true},
		{"post as a candidate", http.MethodPost, path, "candidate", nil, http.StatusForbidden, true},
		{"get as a recruiter", http.MethodGet, path, "recruiter", nil, http.StatusOK, true},
		{"post as a recruiter", http.MethodPost, path, "recruiter", nil, http.StatusOK, true},
		{"bad posting id", http.MethodGet, "/job-postings/nope/applications/" + applicationID.String() + "/ai-advice", "recruiter", nil, http.StatusBadRequest, false},
		{"bad application id", http.MethodPost, "/job-postings/" + postingID.String() + "/applications/nope/ai-advice", "recruiter", nil, http.StatusBadRequest, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			user := authdomain.User{ID: uuid.New(), Role: tc.role, EmailVerified: true, OnboardingRoleSelected: true, OnboardingCompleted: true}
			stub := &hiringAdviceStub{}
			cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{origin}}}
			r := NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(routerAuth{user: user, err: tc.authErr}),
				handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
				handler.NewWalletHandler(&routerWallet{}), handler.NewQuestionBankHandler(nil, time.Minute),
				&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{},
				&handler.InterviewHandlers{}).WithHiringAdviceHandler(handler.NewHiringAdviceHandler(stub)).Setup()

			req := httptest.NewRequest(tc.method, tc.path, nil)
			req.Header.Set("Origin", origin)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			reached := stub.gets+stub.generates > 0
			if w.Code != tc.want || reached != tc.reached {
				t.Fatalf("%s %s: status = %d reached = %v, want %d / %v (body %s)", tc.method, tc.path, w.Code, reached, tc.want, tc.reached, w.Body.String())
			}
			if reached && tc.role == "recruiter" && (stub.caller != user.ID || stub.posting != postingID || stub.app != applicationID) {
				t.Fatalf("the service was asked about %s/%s/%s, want the caller and the path IDs", stub.caller, stub.posting, stub.app)
			}
			if tc.want == http.StatusOK && tc.method == http.MethodGet && !strings.Contains(w.Body.String(), `"advice":null`) {
				t.Fatalf("body = %s, want an explicit null advice", w.Body.String())
			}
		})
	}
}

// Without the handler wired (the advice feature absent) the routes do not exist.
func TestHiringAdviceRoutesAbsentWithoutTheHandler(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const origin = "http://localhost:3000"
	user := authdomain.User{ID: uuid.New(), Role: "recruiter", EmailVerified: true, OnboardingRoleSelected: true, OnboardingCompleted: true}
	cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{origin}}}
	r := NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(routerAuth{user: user}),
		handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
		handler.NewWalletHandler(&routerWallet{}), handler.NewQuestionBankHandler(nil, time.Minute),
		&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{},
		&handler.InterviewHandlers{}).Setup()
	req := httptest.NewRequest(http.MethodGet, "/job-postings/"+uuid.NewString()+"/applications/"+uuid.NewString()+"/ai-advice", nil)
	req.Header.Set("Origin", origin)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404 when the feature is not wired", w.Code)
	}
}
