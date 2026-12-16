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
	knowledgeservice "github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

type previewStub struct{ handler.KnowledgeService }

func (previewStub) Preview(context.Context, uuid.UUID, string, uuid.UUID, string) (knowledgeservice.Preview, error) {
	return knowledgeservice.Preview{}, nil
}

// ai-advice and reverse-preview charge the daily LLM budget inside their service, only when a model is
// really called. The route must not also pre-charge it (AIE-06): that billed two units per request and one
// for a cached advice.
func TestAdviceAndReversePreviewRoutesDoNotPreChargeTheBudget(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const origin = "http://localhost:3000"
	posting := uuid.NewString()
	for _, path := range []string{
		"/job-postings/" + posting + "/applications/" + uuid.NewString() + "/ai-advice",
		"/job-postings/" + posting + "/reverse-preview",
	} {
		budget := &countingBudget{left: 10}
		user := authdomain.User{ID: uuid.New(), Role: "recruiter", EmailVerified: true, OnboardingRoleSelected: true, OnboardingCompleted: true}
		cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{origin}}}
		r := NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(routerAuth{user: user}),
			handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
			handler.NewWalletHandler(&routerWallet{}), handler.NewQuestionBankHandler(nil, time.Minute),
			&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{},
			&handler.InterviewHandlers{}).
			WithHiringAdviceHandler(handler.NewHiringAdviceHandler(&hiringAdviceStub{})).
			WithKnowledgeHandler(handler.NewKnowledgeHandler(previewStub{})).
			WithLLMBudget(budget).Setup()

		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(`{"question":"Is remote work allowed?"}`))
		req.Header.Set("Origin", origin)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("%s = %d %s, want 200", path, w.Code, w.Body.String())
		}
		if budget.calls != 0 {
			t.Fatalf("%s charged the route-level budget %d time(s), want 0", path, budget.calls)
		}
	}
}
