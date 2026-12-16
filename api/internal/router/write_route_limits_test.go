package router

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/config"
)

// Writes that upload to S3, spend coins or open sessions share the per-user limit of the expensive
// routes (SEC-10). The handlers are empty, so the first call may fail; only the second must be a 429.
func TestCostlyWriteRoutesAreRateLimited(t *testing.T) {
	limits := config.RateLimitConfig{Enabled: true, ExpensivePerMinute: 1, ExpensiveBurst: 1}
	for _, tc := range []struct{ name, role, path string }{
		{"apply to a job posting", "candidate", "/job-board/11111111-1111-1111-1111-111111111111/applications"},
		{"create a job posting", "recruiter", "/job-postings"},
		{"create a role profile", "candidate", "/role-profiles"},
		{"start an interview", "candidate", "/interviews"},
		{"buy an inventory slot", "candidate", "/inventory/purchase"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := speechRoute(t, tc.role, nil, limits, &speechChecks{})
			post := func() *httptest.ResponseRecorder {
				req := httptest.NewRequest(http.MethodPost, tc.path, strings.NewReader("{}"))
				req.Header.Set("Origin", "http://localhost:3000")
				req.Header.Set("Content-Type", "application/json")
				w := httptest.NewRecorder()
				r.ServeHTTP(w, req)
				return w
			}
			if w := post(); w.Code == http.StatusTooManyRequests || w.Code == http.StatusUnauthorized || w.Code == http.StatusForbidden {
				t.Fatalf("first status = %d, want the request to reach the handler (%s)", w.Code, w.Body.String())
			}
			if w := post(); w.Code != http.StatusTooManyRequests {
				t.Fatalf("second status = %d, want 429 (%s)", w.Code, w.Body.String())
			}
		})
	}
}
