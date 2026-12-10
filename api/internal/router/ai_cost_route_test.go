package router

import (
	"context"
	"encoding/csv"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"go.uber.org/zap"

	"github.com/cog-forge/rolecue/api/internal/config"
	aicost "github.com/cog-forge/rolecue/api/internal/features/aicost/domain"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
)

type costStub struct {
	handler.AICostReports
	handler.AICostAlerts
	handler.AICostConfig
	reached   bool
	filter    aicost.Query
	threshold *string
	saved     bool
}

func (s *costStub) Summary(_ context.Context, f aicost.Query) (aicost.CostSummary, error) {
	s.reached, s.filter = true, f
	return aicost.CostSummary{TotalUSD: "1.0000000000"}, nil
}

func (s *costStub) SetThreshold(_ context.Context, _ uuid.UUID, usd *string) (aicost.Threshold, error) {
	s.reached, s.threshold, s.saved = true, usd, true
	return aicost.Threshold{USD: usd}, nil
}

func (s *costStub) ThresholdVND(_ context.Context, t aicost.Threshold) (aicost.Threshold, error) {
	return t, nil
}

func (s *costStub) Export(_ context.Context, f aicost.Query) ([]aicost.ExportRow, error) {
	s.reached, s.filter = true, f
	cost := "0.1500000000"
	interview := uuid.MustParse("00000000-0000-4000-8000-0000000000e1")
	return []aicost.ExportRow{{
		CallItem: aicost.CallItem{SentAt: time.Date(2026, 12, 10, 8, 0, 0, 0, time.UTC), Task: "evaluation", Provider: "groq",
			Model: "m", Status: "succeeded", CostUSD: &cost, InterviewID: &interview},
		FXSource: "=HYPERLINK(1)", Basis: "estimated",
	}}, nil
}

func costRouter(role string, authErr error, stub *costStub) http.Handler {
	gin.SetMode(gin.TestMode)
	auth := routerAuth{
		user: authdomain.User{ID: uuid.New(), Role: role, EmailVerified: true, OnboardingRoleSelected: true, OnboardingCompleted: true},
		err:  authErr,
	}
	cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{costOrigin}}}
	return NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(auth),
		handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
		handler.NewWalletHandler(&routerWallet{}), handler.NewQuestionBankHandler(nil, time.Minute),
		&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{},
		&handler.InterviewHandlers{}).WithAICostHandler(handler.NewAdminAICostHandler(stub, stub, stub)).Setup()
}

const costOrigin = "http://localhost:3000"

func costRequest(t *testing.T, stub *costStub, role, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Origin", costOrigin)
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	costRouter(role, nil, stub).ServeHTTP(w, req)
	return w
}

var costRoutes = []string{
	"GET /summary", "GET /series", "GET /breakdown", "GET /calls", "GET /calls/00000000-0000-4000-8000-000000000001",
	"GET /export.csv", "GET /forecast", "GET /threshold", "PUT /threshold", "GET /alerts", "GET /prices", "POST /prices",
	"POST /prices/recalculate", "GET /prices/recalculations", "GET /fx-rates", "POST /fx-rates", "GET /quotas",
	"PUT /quotas", "GET /reconciliations", "POST /reconciliations",
}

func TestAICostRoutesAreAdminOnly(t *testing.T) {
	for _, route := range costRoutes {
		method, path, _ := strings.Cut(route, " ")
		for _, role := range []string{"candidate", "recruiter"} {
			stub := &costStub{}
			w := costRequest(t, stub, role, method, "/admin/ai-costs"+path, "{}")
			if w.Code != http.StatusForbidden || stub.reached {
				t.Errorf("%s as %s: %d", route, role, w.Code)
			}
		}
		req := httptest.NewRequest(method, "/admin/ai-costs"+path, nil)
		req.Header.Set("Origin", costOrigin)
		w := httptest.NewRecorder()
		costRouter("", authdomain.ErrInvalidSession, &costStub{}).ServeHTTP(w, req)
		if w.Code != http.StatusUnauthorized {
			t.Errorf("%s anonymous: %d", route, w.Code)
		}
	}
}

func TestAICostRangeDefaultsToThisMonthAndRejectsBadInput(t *testing.T) {
	stub := &costStub{}
	if w := costRequest(t, stub, "admin", http.MethodGet, "/admin/ai-costs/summary", ""); w.Code != http.StatusOK {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	now := time.Now().UTC()
	if !stub.filter.From.Equal(time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)) || stub.filter.To.Sub(now).Abs() > time.Minute {
		t.Fatalf("%+v", stub.filter)
	}
	costRequest(t, stub, "admin", http.MethodGet, "/admin/ai-costs/summary?from=2026-12-01&to=2026-12-02T12:00:00Z&provider=groq&model=m&task=evaluation&interview_id=00000000-0000-4000-8000-0000000000e1", "")
	f := stub.filter
	if f.Provider != "groq" || f.Model != "m" || f.Task != "evaluation" || f.InterviewID == uuid.Nil || f.To.Hour() != 12 || f.From.Day() != 1 {
		t.Fatalf("%+v", f)
	}
	for _, query := range []string{"from=yesterday", "from=2026-12-02&to=2026-12-01", "from=2025-01-01&to=2026-12-01", "interview_id=abc"} {
		stub := &costStub{}
		if w := costRequest(t, stub, "admin", http.MethodGet, "/admin/ai-costs/summary?"+query, ""); w.Code != http.StatusBadRequest || stub.reached {
			t.Errorf("%s: %d", query, w.Code)
		}
	}
}

func TestAICostThresholdNeedsAnExplicitValue(t *testing.T) {
	stub := &costStub{}
	if w := costRequest(t, stub, "admin", http.MethodPut, "/admin/ai-costs/threshold", `{}`); w.Code != http.StatusBadRequest || stub.saved {
		t.Fatalf("missing usd: %d", w.Code)
	}
	if w := costRequest(t, stub, "admin", http.MethodPut, "/admin/ai-costs/threshold", `{"usd":null}`); w.Code != http.StatusOK || !stub.saved || stub.threshold != nil {
		t.Fatalf("null: %d %v", w.Code, stub.threshold)
	}
	if w := costRequest(t, stub, "admin", http.MethodPut, "/admin/ai-costs/threshold", `{"usd":"50"}`); w.Code != http.StatusOK || *stub.threshold != "50" {
		t.Fatalf("50: %d %s", w.Code, w.Body)
	}
}

func TestAICostCSV(t *testing.T) {
	w := costRequest(t, &costStub{}, "admin", http.MethodGet, "/admin/ai-costs/export.csv", "")
	if w.Code != http.StatusOK || !strings.HasPrefix(w.Header().Get("Content-Type"), "text/csv") || !strings.Contains(w.Header().Get("Content-Disposition"), "attachment") {
		t.Fatalf("%d %v", w.Code, w.Header())
	}
	rows, err := csv.NewReader(w.Body).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	header := []string{"sent_at", "task", "provider", "model", "status", "cost_usd", "cost_vnd", "vnd_per_usd", "fx_source", "basis", "interview_id"}
	want := []string{"2026-12-10T08:00:00Z", "evaluation", "groq", "m", "succeeded", "0.1500000000", "", "", "'=HYPERLINK(1)", "estimated", "00000000-0000-4000-8000-0000000000e1"}
	if len(rows) != 2 || !slices.Equal(rows[0], header) || !slices.Equal(rows[1], want) {
		t.Fatalf("%v", rows)
	}
}
