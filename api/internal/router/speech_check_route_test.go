package router

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/runtime"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

// speechChecks counts the recordings that reach the checker.
type speechChecks struct{ calls int }

func (s *speechChecks) Check(context.Context, string, []byte) (runtime.SpeechResult, error) {
	s.calls++
	return runtime.SpeechResult{Status: runtime.SpeechOK, Text: "hello"}, nil
}

func speechRoute(t *testing.T, role string, authErr error, limits config.RateLimitConfig, checks *speechChecks) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	auth := routerAuth{
		user: authdomain.User{ID: uuid.New(), Role: role, EmailVerified: true, OnboardingRoleSelected: true, OnboardingCompleted: true},
		err:  authErr,
	}
	cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{"http://localhost:3000"}}, RateLimit: limits}
	return NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(auth),
		handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
		handler.NewWalletHandler(&routerWallet{}), handler.NewQuestionBankHandler(nil, time.Minute),
		&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{},
		&handler.InterviewHandlers{SpeechCheck: handler.NewSpeechCheckHandler(checks)}).Setup()
}

func postSpeech(r *gin.Engine) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "/interviews/speech-check", bytes.NewReader([]byte("audio")))
	req.Header.Set("Origin", "http://localhost:3000")
	req.Header.Set("Content-Type", "audio/webm")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

// The speech check is for a signed-in Candidate; everyone else is stopped before the recording is read.
func TestSpeechCheckRouteIsCandidateOnly(t *testing.T) {
	for _, tc := range []struct {
		name    string
		role    string
		authErr error
		want    int
		reaches bool
	}{
		{"unauthenticated", "", authdomain.ErrInvalidSession, http.StatusUnauthorized, false},
		{"recruiter", "recruiter", nil, http.StatusForbidden, false},
		{"candidate", "candidate", nil, http.StatusOK, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			checks := &speechChecks{}
			w := postSpeech(speechRoute(t, tc.role, tc.authErr, config.RateLimitConfig{}, checks))
			if w.Code != tc.want {
				t.Fatalf("status = %d, want %d (%s)", w.Code, tc.want, w.Body.String())
			}
			if (checks.calls > 0) != tc.reaches {
				t.Fatalf("checker reached = %v, want %v", checks.calls > 0, tc.reaches)
			}
		})
	}
}

// The check costs speech-service time, so it takes the per-user limit of the expensive routes.
func TestSpeechCheckRouteIsRateLimited(t *testing.T) {
	checks := &speechChecks{}
	r := speechRoute(t, "candidate", nil, config.RateLimitConfig{Enabled: true, ExpensivePerMinute: 1, ExpensiveBurst: 1}, checks)
	if w := postSpeech(r); w.Code != http.StatusOK {
		t.Fatalf("first status = %d (%s)", w.Code, w.Body.String())
	}
	w := postSpeech(r)
	if w.Code != http.StatusTooManyRequests {
		t.Fatalf("second status = %d, want 429 (%s)", w.Code, w.Body.String())
	}
	if checks.calls != 1 {
		t.Fatalf("checker reached %d times, want 1", checks.calls)
	}
}
