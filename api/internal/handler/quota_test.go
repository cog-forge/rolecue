package handler

import (
	"net/http/httptest"
	"testing"

	auth "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func TestQuotaPermissions(t *testing.T) {
	h := &AccountsHandler{}
	for _, tc := range []struct {
		role   string
		fn     gin.HandlerFunc
		status int
	}{{"", h.RequestQuota, 401}, {"candidate", h.DecideQuota, 403}, {"recruiter", h.PendingQuotas, 403}, {"admin", h.RequestQuota, 403}} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("POST", "/", nil)
		if tc.role != "" {
			c.Set("auth.middleware.currentUser", auth.User{ID: uuid.New(), Role: tc.role})
		}
		tc.fn(c)
		if w.Code != tc.status {
			t.Errorf("%s got %d", tc.role, w.Code)
		}
	}
}
