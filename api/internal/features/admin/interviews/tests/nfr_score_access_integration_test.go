//go:build integration

package tests

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/admin/interviews/domain"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	authrepository "github.com/cog-forge/rolecue/api/internal/features/auth/repository"
	authservice "github.com/cog-forge/rolecue/api/internal/features/auth/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/router"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"
)

// nfrSessions replaces the auth server's session verification. The API still loads the role,
// lock, verification and MFA state from PostgreSQL on every request.
type nfrSessions map[string]uuid.UUID

const nfrPracticeScore = 72.5

func (s nfrSessions) Verify(_ context.Context, req *http.Request) (authservice.VerifiedSession, error) {
	cookie, err := req.Cookie("nfr.session_token")
	if err != nil {
		return authservice.VerifiedSession{}, authdomain.ErrInvalidSession
	}
	id, ok := s[cookie.Value]
	if !ok {
		return authservice.VerifiedSession{}, authdomain.ErrInvalidSession
	}
	return authservice.VerifiedSession{UserID: id}, nil
}

func TestNFR4_AdminCannotReadRecruitmentScores(t *testing.T) {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		t.Fatal("DATABASE_URL must point to a migrated test database")
	}
	ctx := t.Context()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal("could not create the test database pool")
	}
	t.Cleanup(pool.Close)
	s := newSeed(t, ctx, pool)
	admin, locked, unverified := s.user("admin"), s.user("admin"), s.user("admin")
	s.exec(`UPDATE public.users SET two_factor_enabled = true WHERE id IN ($1, $2, $3)`, admin, locked, unverified)
	s.exec(`UPDATE public.users SET is_locked = true WHERE id = $1`, locked)
	s.exec(`UPDATE public.users SET email_verified = false WHERE id = $1`, unverified)
	candidate, recruiter := s.user("candidate"), s.user("recruiter")
	posting := s.posting(recruiter, "NFR recruitment posting")
	application := s.application(posting, candidate)
	roleProfile := s.roleProfile(candidate)
	interview := s.interview(interviewSpec{
		roleProfileID: roleProfile, interviewType: domain.TypeRecruitment,
		applicationID: uuidPtr(application), score: f64Ptr(83.25),
	})
	practice := s.interview(interviewSpec{roleProfileID: roleProfile, interviewType: domain.TypePractice, score: f64Ptr(nfrPracticeScore)})
	s.exec(`UPDATE public.interviews SET completed_at = CURRENT_TIMESTAMP, end_reason = 'completed' WHERE id IN ($1, $2)`, interview, practice)

	sessions := nfrSessions{}
	auth := authservice.NewService(sessions, authrepository.NewRepository(pool),
		authservice.WithAdminMFA(authservice.AdminMFAPolicy{Required: true}))
	previousMode := gin.Mode()
	gin.SetMode(gin.TestMode)
	t.Cleanup(func() { gin.SetMode(previousMode) })
	engine := router.NewRouter(&config.Config{}, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(auth),
		nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil,
		handler.NewAdminInterviewsHandler(newService(t, pool)), nil, &handler.InterviewHandlers{}).Setup()

	probes := []struct {
		name   string
		userID uuid.UUID
		status int
	}{
		{"no session", uuid.Nil, http.StatusUnauthorized},
		{"candidate", candidate, http.StatusForbidden},
		{"recruiter", recruiter, http.StatusForbidden},
		{"locked admin", locked, http.StatusForbidden},
		{"unverified admin", unverified, http.StatusForbidden},
		{"admin", admin, http.StatusOK},
	}
	routes := []struct {
		name    string
		path    string
		list    bool
		expects map[uuid.UUID]string
	}{
		{"list", "/admin/interviews?candidate_id=" + candidate.String(), true, map[uuid.UUID]string{interview: domain.TypeRecruitment, practice: domain.TypePractice}},
		{"recruitment detail", "/admin/interviews/" + interview.String(), false, map[uuid.UUID]string{interview: domain.TypeRecruitment}},
		{"practice detail", "/admin/interviews/" + practice.String(), false, map[uuid.UUID]string{practice: domain.TypePractice}},
	}
	violations := 0
	for _, route := range routes {
		for _, probe := range probes {
			if !t.Run(route.name+"/"+probe.name, func(t *testing.T) {
				req := httptest.NewRequestWithContext(ctx, http.MethodGet, route.path, nil)
				if probe.userID != uuid.Nil {
					token := uuid.NewString()
					sessions[token] = probe.userID
					req.AddCookie(&http.Cookie{Name: "nfr.session_token", Value: token})
				}
				w := httptest.NewRecorder()
				engine.ServeHTTP(w, req)
				if w.Code != probe.status {
					t.Fatalf("HTTP status = %d, want %d", w.Code, probe.status)
				}
				if w.Code == http.StatusOK {
					assertNFRAdminInterviewScores(t, w.Body.Bytes(), route.list, route.expects)
				}
			}) {
				violations++
			}
		}
	}
	t.Logf("N-4: 2 Admin interview routes, %d cases x %d probes, %d violations", len(routes), len(probes), violations)
}

func assertNFRAdminInterviewScores(t *testing.T, payload []byte, list bool, expects map[uuid.UUID]string) {
	t.Helper()
	var body struct {
		Data json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(payload, &body); err != nil {
		t.Fatal("invalid response envelope")
	}
	type row struct {
		ID        uuid.UUID       `json:"id"`
		Type      string          `json:"type"`
		HasReport bool            `json:"has_report"`
		Score     json.RawMessage `json:"score"`
	}
	var page struct {
		Items []row `json:"items"`
	}
	if list {
		if err := json.Unmarshal(body.Data, &page); err != nil {
			t.Fatal("invalid interview list response")
		}
	} else {
		var detail row
		if err := json.Unmarshal(body.Data, &detail); err != nil {
			t.Fatal("invalid interview detail response")
		}
		page.Items = []row{detail}
	}
	if len(page.Items) != len(expects) {
		t.Fatalf("interviews = %d, want %d", len(page.Items), len(expects))
	}
	seen := make(map[uuid.UUID]bool, len(page.Items))
	for _, item := range page.Items {
		wantType, ok := expects[item.ID]
		if !ok || seen[item.ID] || item.Type != wantType || !item.HasReport {
			t.Fatal("response must identify each seeded evaluated interview once")
		}
		seen[item.ID] = true
		if wantType == domain.TypeRecruitment {
			if string(item.Score) != "null" {
				t.Error("Admin recruitment interview score must be explicitly null")
			}
			continue
		}
		var score float64
		if err := json.Unmarshal(item.Score, &score); err != nil || score != nfrPracticeScore {
			t.Error("Admin practice interview must retain its stored score")
		}
	}
}
