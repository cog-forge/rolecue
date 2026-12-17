package handler

import (
	"net/http/httptest"
	"testing"

	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func TestLocationsInvalidParams(t *testing.T) {
	for _, query := range []string{"limit=a", "limit=1&limit=2", "q=a&q=b"} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Set("auth.middleware.currentUser", authdomain.User{ID: uuid.New(), Role: "candidate"})
		c.Request = httptest.NewRequest("GET", "/job-board/locations?"+query, nil)
		NewJobBoardHandler(nil).Locations(c)
		if w.Code != 400 {
			t.Fatal(w.Code)
		}
	}
}
