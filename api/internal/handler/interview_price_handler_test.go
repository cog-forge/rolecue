package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// priceOnlyInterviews answers PracticePrice; the other session methods are not reached by this route.
type priceOnlyInterviews struct {
	InterviewService
	coins int32
	user  uuid.UUID
}

func (s *priceOnlyInterviews) PracticePrice(_ context.Context, candidateID uuid.UUID, role string) (domain.PracticePrice, error) {
	if role != "candidate" {
		return domain.PracticePrice{}, apperror.New(apperror.CodeForbidden, "only candidates have a practice price")
	}
	s.user = candidateID
	return domain.PracticePrice{PracticeCoins: s.coins}, nil
}

func priceRouter(service InterviewService, user *authdomain.User) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		if user != nil {
			c.Set("auth.middleware.currentUser", *user)
		}
	})
	r.GET("/interviews/practice-price", NewInterviewHandler(service).PracticePrice)
	return r
}

func TestPracticePriceRoute(t *testing.T) {
	candidateUser := &authdomain.User{ID: uuid.New(), Role: "candidate"}
	cases := map[string]struct {
		user   *authdomain.User
		status int
		code   string
		coins  int32
	}{
		"a candidate gets their own price":  {candidateUser, http.StatusOK, "", 0},
		"a recruiter has no practice price": {&authdomain.User{ID: uuid.New(), Role: "recruiter"}, http.StatusForbidden, "FORBIDDEN", 0},
		"signed out":                        {nil, http.StatusUnauthorized, "INVALID_TOKEN", 0},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			service := &priceOnlyInterviews{coins: 0}
			recorder := httptest.NewRecorder()
			priceRouter(service, tc.user).ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/interviews/practice-price", nil))
			if recorder.Code != tc.status {
				t.Fatalf("status = %d, want %d: %s", recorder.Code, tc.status, recorder.Body)
			}
			var body struct {
				Success bool `json:"success"`
				Data    *struct {
					PracticeCoins *int32 `json:"practice_coins"`
				} `json:"data"`
				Error *struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if tc.code != "" {
				if body.Error == nil || body.Error.Code != tc.code {
					t.Fatalf("error = %+v, want %s", body.Error, tc.code)
				}
				return
			}
			// A free price is sent as 0, not left out, so the screen knows the session costs nothing.
			if body.Data == nil || body.Data.PracticeCoins == nil || *body.Data.PracticeCoins != tc.coins {
				t.Fatalf("data = %s, want practice_coins %d", recorder.Body, tc.coins)
			}
			if got := recorder.Header().Get("Cache-Control"); got != "no-store" {
				t.Fatalf("Cache-Control = %q, want no-store: the price is this account's", got)
			}
			if service.user != tc.user.ID {
				t.Fatalf("price read for %s, want the signed-in candidate %s", service.user, tc.user.ID)
			}
		})
	}
}
