package router

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

func questionBankRouter(t *testing.T, role string) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	const origin = "http://localhost:3000"
	auth := routerAuth{user: authdomain.User{ID: uuid.New(), Role: role, EmailVerified: true, OnboardingRoleSelected: true, OnboardingCompleted: true}}
	cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{origin}}}
	rb := handler.NewReusableBankHandler(nil)
	rb.QB2 = handler.NewQBank2Handler(qbank2.NewService(nil, nil))
	return NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(auth),
		handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
		handler.NewWalletHandler(&routerWallet{}), handler.NewQuestionBankHandler(nil, time.Minute),
		&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{}, &handler.InterviewHandlers{}).
		WithReusableBankHandler(rb).Setup()
}

// The configurable lists and preferences sit next to /question-bank/:id. Each route must resolve to its own
// handler (a static segment such as "options" must never be read as a question id) and be recruiter only.
func TestQuestionBankOptionRoutesResolveToTheirHandlers(t *testing.T) {
	engine := questionBankRouter(t, "recruiter")
	want := map[string]string{
		"GET /recruiter/question-bank/options":                   "ListOptions",
		"POST /recruiter/question-bank/options/:kind":            "CreateOption",
		"PUT /recruiter/question-bank/options/:kind/order":       "ReorderOptions",
		"PATCH /recruiter/question-bank/options/:kind/:key":      "UpdateOption",
		"POST /recruiter/question-bank/options/:kind/:key/reset": "ResetOption",
		"DELETE /recruiter/question-bank/options/:kind/:key":     "DeleteOption",
		"GET /recruiter/question-bank/preferences":               "GetPreferences",
		"PUT /recruiter/question-bank/preferences":               "SetPreferences",
	}
	got := map[string]string{}
	for _, r := range engine.Routes() {
		got[r.Method+" "+r.Path] = r.Handler
	}
	for route, fn := range want {
		h, ok := got[route]
		if !ok {
			t.Errorf("%s is not registered", route)
			continue
		}
		if !strings.Contains(h, "."+fn) {
			t.Errorf("%s is served by %s, want %s", route, h, fn)
		}
	}
}

func TestQuestionBankOptionRoutesRefuseOtherRoles(t *testing.T) {
	const origin = "http://localhost:3000"
	for _, role := range []string{"candidate", "admin"} {
		engine := questionBankRouter(t, role)
		for _, call := range []struct{ method, path string }{
			{http.MethodGet, "/recruiter/question-bank/options"},
			{http.MethodPut, "/recruiter/question-bank/preferences"},
			{http.MethodDelete, "/recruiter/question-bank/options/difficulty/expert"},
		} {
			req := httptest.NewRequest(call.method, call.path, strings.NewReader("{}"))
			req.Header.Set("Origin", origin)
			req.Header.Set("Content-Type", "application/json")
			w := httptest.NewRecorder()
			engine.ServeHTTP(w, req)
			if w.Code != http.StatusForbidden {
				t.Errorf("%s %s as %s: got %d, want 403", call.method, call.path, role, w.Code)
			}
		}
	}
}
