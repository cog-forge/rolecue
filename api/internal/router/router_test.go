package router

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	authservice "github.com/cog-forge/rolecue/api/internal/features/auth/service"
	walletdomain "github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

type routerAuth struct {
	authservice.AuthService
	user authdomain.User
	err  error
}

func (a routerAuth) Authenticate(context.Context, *http.Request) (authdomain.User, []string, error) {
	return a.user, nil, a.err
}

func TestQuestionBankRoutesRequireOnboarding(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const origin = "http://localhost:3000"
	routes := []struct{ method, path string }{
		{http.MethodGet, "/job-postings/invalid-id/questions"},
		{http.MethodPost, "/job-postings/invalid-id/questions/generate"},
		{http.MethodPost, "/job-postings/invalid-id/questions"},
		{http.MethodPatch, "/job-postings/invalid-id/questions/invalid-id"},
		{http.MethodDelete, "/job-postings/invalid-id/questions/invalid-id"},
		{http.MethodDelete, "/job-postings/invalid-id/evaluation-weights"},
		{http.MethodGet, "/job-postings/invalid-id/applications"},
		{http.MethodPost, "/job-postings/invalid-id/applications/invalid-id/approve-cv"},
		{http.MethodPost, "/job-postings/invalid-id/applications/invalid-id/reject-cv"},
	}
	for _, tc := range []struct {
		name      string
		completed bool
		selected  bool
		authError error
		status    int
		code      apperror.Code
	}{
		{"unauthenticated", false, false, authdomain.ErrInvalidSession, http.StatusUnauthorized, apperror.CodeInvalidToken},
		{"onboarding pending", false, false, nil, http.StatusForbidden, apperror.CodeForbidden},
		{"role selected", false, true, nil, http.StatusForbidden, apperror.CodeForbidden},
		// An invalid ID proves the completed user reaches handler validation without
		// calling the database or LLM; pending users must be rejected before it.
		{"onboarding complete", true, true, nil, http.StatusBadRequest, apperror.CodeValidation},
	} {
		t.Run(tc.name, func(t *testing.T) {
			auth := routerAuth{
				user: authdomain.User{Role: "recruiter", EmailVerified: true, OnboardingCompleted: tc.completed, OnboardingRoleSelected: tc.selected},
				err:  tc.authError,
			}
			cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{origin}}}
			r := NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(auth),
				handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
				handler.NewWalletHandler(nil), handler.NewQuestionBankHandler(nil, time.Minute),
				&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{}, &handler.InterviewHandlers{}).Setup()
			for _, route := range routes {
				t.Run(route.method+" "+route.path, func(t *testing.T) {
					req := httptest.NewRequest(route.method, route.path, nil)
					req.Header.Set("Origin", origin)
					w := httptest.NewRecorder()
					r.ServeHTTP(w, req)
					var body response.Envelope
					if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
						t.Fatal(err)
					}
					if w.Code != tc.status || body.Error == nil || body.Error.Code != tc.code {
						t.Fatalf("status=%d body=%s, want %d %s", w.Code, w.Body.String(), tc.status, tc.code)
					}
				})
			}
			if tc.authError == nil {
				w := httptest.NewRecorder()
				r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/auth/me", nil))
				if w.Code != http.StatusOK {
					t.Fatalf("bootstrap must stay accessible: status=%d body=%s", w.Code, w.Body.String())
				}
			}
		})
	}
}

type routerWallet struct {
	calls int
}

func (s *routerWallet) GetWallet(context.Context, uuid.UUID) (walletdomain.Wallet, error) {
	s.calls++
	return walletdomain.Wallet{}, nil
}

func (s *routerWallet) ListTransactions(context.Context, uuid.UUID, walletdomain.TransactionFilter, int32, int32) ([]walletdomain.Transaction, int64, error) {
	s.calls++
	return []walletdomain.Transaction{}, 0, nil
}

func (s *routerWallet) ListPackages(context.Context) ([]walletdomain.CoinPackage, error) {
	s.calls++
	return []walletdomain.CoinPackage{}, nil
}

func (s *routerWallet) CreateDepositCheckout(context.Context, uuid.UUID, uuid.UUID, string, string) (walletdomain.DepositCheckoutResponse, error) {
	s.calls++
	return walletdomain.DepositCheckoutResponse{}, nil
}

func (s *routerWallet) SyncDepositStatus(context.Context, uuid.UUID, int64) (walletdomain.Transaction, error) {
	s.calls++
	return walletdomain.Transaction{}, nil
}

func (s *routerWallet) HandlePayOSWebhook(context.Context, []byte) error {
	s.calls++
	return nil
}

func (s *routerWallet) GetBillingSummary(context.Context, walletdomain.AdminTransactionFilter) (walletdomain.BillingSummary, error) {
	s.calls++
	return walletdomain.BillingSummary{}, nil
}

func (s *routerWallet) ListBillingTransactions(context.Context, walletdomain.AdminTransactionFilter) (walletdomain.AdminTransactionPage, error) {
	s.calls++
	return walletdomain.AdminTransactionPage{}, nil
}

func (s *routerWallet) GetBillingTransaction(context.Context, uuid.UUID) (walletdomain.AdminTransactionItem, error) {
	s.calls++
	return walletdomain.AdminTransactionItem{}, nil
}

func (s *routerWallet) GetRevenueReport(context.Context, walletdomain.RevenueReportRequest) (walletdomain.RevenueReport, error) {
	s.calls++
	return walletdomain.RevenueReport{}, nil
}

func TestWalletRoutesRequireOnboarding(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const origin = "http://localhost:3000"
	routes := []struct{ method, path, body string }{
		{http.MethodGet, "/wallet", ""},
		{http.MethodGet, "/wallet/transactions", ""},
		{http.MethodGet, "/wallet/packages", ""},
		{http.MethodPost, "/wallet/deposit/checkout", `{"package_id":"00000000-0000-0000-0000-000000000001"}`},
		{http.MethodPost, "/wallet/deposit/sync", `{"order_code":100201}`},
	}
	for _, role := range []string{"candidate", "recruiter"} {
		for _, tc := range []struct {
			name                string
			selected, completed bool
			authError           error
			status, calls       int
		}{
			{"unauthenticated", false, false, authdomain.ErrInvalidSession, http.StatusUnauthorized, 0},
			{"onboarding pending", false, false, nil, http.StatusForbidden, 0},
			{"role selected", true, false, nil, http.StatusForbidden, 0},
			{"onboarding complete", true, true, nil, http.StatusOK, 1},
		} {
			t.Run(role+"/"+tc.name, func(t *testing.T) {
				auth := routerAuth{
					user: authdomain.User{ID: uuid.New(), Role: role, EmailVerified: true,
						OnboardingRoleSelected: tc.selected, OnboardingCompleted: tc.completed},
					err: tc.authError,
				}
				wallet := &routerWallet{}
				cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{origin}}}
				r := NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(auth),
					handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
					handler.NewWalletHandler(wallet), handler.NewQuestionBankHandler(nil, time.Minute),
					&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{}, &handler.InterviewHandlers{}).Setup()
				for _, route := range routes {
					t.Run(route.method+" "+route.path, func(t *testing.T) {
						wallet.calls = 0
						req := httptest.NewRequest(route.method, route.path, strings.NewReader(route.body))
						req.Header.Set("Origin", origin)
						req.Header.Set("Content-Type", "application/json")
						w := httptest.NewRecorder()
						r.ServeHTTP(w, req)
						if w.Code != tc.status || wallet.calls != tc.calls {
							t.Fatalf("status=%d calls=%d body=%s, want %d and %d calls", w.Code, wallet.calls, w.Body.String(), tc.status, tc.calls)
						}
						if tc.status == http.StatusForbidden {
							var body response.Envelope
							if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
								t.Fatal(err)
							}
							if body.Error == nil || body.Error.Code != apperror.CodeForbidden || body.Error.Message != "complete onboarding before using your workspace" {
								t.Fatalf("unexpected onboarding error: %s", w.Body.String())
							}
						}
					})
				}
			})
		}
	}
}

func TestPayOSWebhookDoesNotRequireSession(t *testing.T) {
	gin.SetMode(gin.TestMode)
	wallet := &routerWallet{}
	auth := routerAuth{err: authdomain.ErrInvalidSession}
	r := NewRouter(&config.Config{}, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(auth),
		handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
		handler.NewWalletHandler(wallet), handler.NewQuestionBankHandler(nil, time.Minute),
		&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{}, &handler.InterviewHandlers{}).Setup()
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/wallet/webhook/payos", strings.NewReader(`{}`)))
	if w.Code != http.StatusOK || wallet.calls != 1 {
		t.Fatalf("status=%d calls=%d body=%s, want webhook handler to run without a session", w.Code, wallet.calls, w.Body.String())
	}
}

func TestAdminBillingRoutesRequireAdminRoleAndDisallowMutations(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const origin = "http://localhost:3000"
	txID := uuid.New()
	readRoutes := []string{
		"/admin/billing/summary",
		"/admin/billing/transactions",
		"/admin/billing/transactions/" + txID.String(),
		"/admin/billing/export",
		"/admin/billing/revenue-report",
	}

	for _, tc := range []struct {
		name      string
		role      string
		authErr   error
		wantCode  int
		wantCalls int
	}{
		{"unauthenticated", "", authdomain.ErrInvalidSession, http.StatusUnauthorized, 0},
		{"candidate_forbidden", "candidate", nil, http.StatusForbidden, 0},
		{"recruiter_forbidden", "recruiter", nil, http.StatusForbidden, 0},
		{"admin_allowed", "admin", nil, http.StatusOK, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			auth := routerAuth{
				user: authdomain.User{
					ID:                     uuid.New(),
					Role:                   tc.role,
					EmailVerified:          true,
					OnboardingRoleSelected: true,
					OnboardingCompleted:    true,
				},
				err: tc.authErr,
			}
			wallet := &routerWallet{}
			cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{origin}}}
			r := NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(auth),
				handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
				handler.NewWalletHandler(wallet), handler.NewQuestionBankHandler(nil, time.Minute),
				&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{}, &handler.InterviewHandlers{}).Setup()

			for _, path := range readRoutes {
				wallet.calls = 0
				req := httptest.NewRequest(http.MethodGet, path, nil)
				req.Header.Set("Origin", origin)
				w := httptest.NewRecorder()
				r.ServeHTTP(w, req)
				if w.Code != tc.wantCode || wallet.calls != tc.wantCalls {
					t.Fatalf("GET %s (%s): status=%d calls=%d, want %d and %d calls", path, tc.name, w.Code, wallet.calls, tc.wantCode, tc.wantCalls)
				}
			}
		})
	}

	// Verify read-only compliance (KAN-191): mutation routes must NOT exist.
	auth := routerAuth{
		user: authdomain.User{ID: uuid.New(), Role: "admin", EmailVerified: true},
	}
	wallet := &routerWallet{}
	r := NewRouter(&config.Config{}, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(auth),
		handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
		handler.NewWalletHandler(wallet), handler.NewQuestionBankHandler(nil, time.Minute),
		&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{}, &handler.InterviewHandlers{}).Setup()

	removedMutationRoutes := []string{
		"/admin/billing/transactions/" + txID.String() + "/sync",
		"/admin/billing/transactions/" + txID.String() + "/cancel",
		"/admin/billing/transactions/" + txID.String() + "/refund",
		"/admin/billing/refund",
	}
	for _, path := range removedMutationRoutes {
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(`{}`))
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusNotFound {
			t.Fatalf("POST %s returned %d, want 404 Not Found (read-only admin billing)", path, w.Code)
		}
	}
}

// The overview is Admin-only and read-only (KAN-71). Non-admins never reach the handler, which here has
// no service, so reaching it would panic.
func TestAdminOverviewRouteRequiresAdminAndIsReadOnly(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const origin = "http://localhost:3000"
	for _, tc := range []struct {
		name    string
		role    string
		authErr error
		want    int
	}{
		{"unauthenticated", "", authdomain.ErrInvalidSession, http.StatusUnauthorized},
		{"candidate", "candidate", nil, http.StatusForbidden},
		{"recruiter", "recruiter", nil, http.StatusForbidden},
	} {
		t.Run(tc.name, func(t *testing.T) {
			auth := routerAuth{
				user: authdomain.User{ID: uuid.New(), Role: tc.role, EmailVerified: true, OnboardingRoleSelected: true, OnboardingCompleted: true},
				err:  tc.authErr,
			}
			cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{origin}}}
			r := NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(auth),
				handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
				handler.NewWalletHandler(&routerWallet{}), handler.NewQuestionBankHandler(nil, time.Minute),
				&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{}, &handler.InterviewHandlers{}).Setup()

			req := httptest.NewRequest(http.MethodGet, "/admin/overview?days=7", nil)
			req.Header.Set("Origin", origin)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code != tc.want {
				t.Fatalf("GET /admin/overview as %s: status = %d, want %d", tc.name, w.Code, tc.want)
			}
			// Nothing but GET exists on the route.
			for _, method := range []string{http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete} {
				req := httptest.NewRequest(method, "/admin/overview", nil)
				req.Header.Set("Origin", origin)
				w := httptest.NewRecorder()
				r.ServeHTTP(w, req)
				if w.Code != http.StatusNotFound && w.Code != http.StatusMethodNotAllowed && w.Code != tc.want {
					t.Fatalf("%s /admin/overview as %s: status = %d", method, tc.name, w.Code)
				}
			}
		})
	}
}

func TestReadyzRouteRegistered(t *testing.T) {
	gin.SetMode(gin.TestMode)
	cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{"http://localhost:3000"}}}
	ready := handler.NewHealthHandlerWithReadiness(func(context.Context) error { return nil })
	r := NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(routerAuth{}),
		ready, &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
		handler.NewWalletHandler(&routerWallet{}), handler.NewQuestionBankHandler(nil, time.Minute),
		&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{},
		&handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{},
		&handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{},
		&handler.AdminOverviewHandler{}, &handler.InterviewHandlers{}).Setup()

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("GET /readyz status = %d, want %d", w.Code, http.StatusOK)
	}
}
