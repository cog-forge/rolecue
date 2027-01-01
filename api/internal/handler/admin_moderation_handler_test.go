package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/service"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// fakeModeration records what the handler passes on. The embedded nil interface panics on a method a test does
// not expect.
type fakeModeration struct {
	ModerationService
	calls     int
	admin, id uuid.UUID
	language  string
	reason    string
	ruleIDs   []string
}

func (f *fakeModeration) ReviewWithAI(_ context.Context, adminID uuid.UUID, _ string, id uuid.UUID, language string) (domain.AIReviewSummary, error) {
	f.calls++
	f.admin, f.id, f.language = adminID, id, language
	return domain.AIReviewSummary{Recommendation: domain.RecommendReview, Language: language}, nil
}

func (f *fakeModeration) Reject(_ context.Context, adminID uuid.UUID, _ string, id uuid.UUID, _ int32, reason string, ruleIDs []string) (domain.ReviewPosting, error) {
	f.calls++
	f.admin, f.id, f.reason, f.ruleIDs = adminID, id, reason, ruleIDs
	return domain.ReviewPosting{ID: id, Status: domain.PostingStatusRejected, RejectRuleIDs: ruleIDs}, nil
}

func callModeration(svc ModerationService, admin uuid.UUID, path, body string) *httptest.ResponseRecorder {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.Use(func(c *gin.Context) {
		c.Set("auth.middleware.currentUser", authdomain.User{ID: admin, Role: "admin"})
		c.Next()
	})
	h := NewModerationHandler(svc)
	engine.POST("/admin/job-postings/:id/ai-review", h.ReviewWithAI)
	engine.POST("/admin/job-postings/:id/reject", h.Reject)
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	recorder := httptest.NewRecorder()
	engine.ServeHTTP(recorder, req)
	return recorder
}

func TestAIReviewReadsTheLanguage(t *testing.T) {
	admin, id := uuid.New(), uuid.New()
	path := "/admin/job-postings/" + id.String() + "/ai-review"
	for query, want := range map[string]string{"": "en", "?language=en": "en", "?language=vi": "vi"} {
		t.Run("accepts "+query, func(t *testing.T) {
			svc := &fakeModeration{}
			recorder := callModeration(svc, admin, path+query, "")
			if recorder.Code != http.StatusOK || svc.language != want || svc.admin != admin || svc.id != id {
				t.Fatalf("status = %d service = %+v, want language %q", recorder.Code, svc, want)
			}
		})
	}
	for _, query := range []string{"?language=", "?language=fr", "?language=VI", "?language=vi&language=vi", "?language=vi&language=en"} {
		t.Run("refuses "+query, func(t *testing.T) {
			svc := &fakeModeration{}
			recorder := callModeration(svc, admin, path+query, "")
			if recorder.Code != http.StatusBadRequest || svc.calls != 0 || !strings.Contains(recorder.Body.String(), "VALIDATION_ERROR") {
				t.Fatalf("status = %d calls = %d body = %s", recorder.Code, svc.calls, recorder.Body.String())
			}
		})
	}
}

type slowModeration struct{ ModerationService }

func (slowModeration) ReviewWithAI(context.Context, uuid.UUID, string, uuid.UUID, string) (domain.AIReviewSummary, error) {
	time.Sleep(100 * time.Millisecond)
	return domain.AIReviewSummary{Recommendation: domain.RecommendReview}, nil
}

// A real server: a recorder cannot reproduce net/http's write deadline.
func TestAIReviewOutlastsTheServerWriteTimeout(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.Use(func(c *gin.Context) {
		c.Set("auth.middleware.currentUser", authdomain.User{ID: uuid.New(), Role: "admin"})
	})
	engine.POST("/admin/job-postings/:id/ai-review", NewModerationHandler(slowModeration{}).ReviewWithAI)
	server := httptest.NewUnstartedServer(engine)
	server.Config.WriteTimeout = 25 * time.Millisecond
	server.Start()
	defer server.Close()
	client := server.Client()
	client.Timeout = 5 * time.Second
	response, err := client.Post(server.URL+"/admin/job-postings/"+uuid.NewString()+"/ai-review", "application/json", nil)
	if err != nil {
		t.Fatalf("the review was lost: %v", err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", response.StatusCode)
	}
}

func TestRejectPassesTheReasonAndTheRules(t *testing.T) {
	admin, id := uuid.New(), uuid.New()
	svc := &fakeModeration{}
	recorder := callModeration(svc, admin, "/admin/job-postings/"+id.String()+"/reject", `{"reject_reason":"Add the salary","rule_ids":["JP-08","JP-09"]}`)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	if svc.admin != admin || svc.id != id || svc.reason != "Add the salary" || !slices.Equal(svc.ruleIDs, []string{"JP-08", "JP-09"}) {
		t.Fatalf("service saw %+v", svc)
	}
}

func TestRejectRefusesMalformedBodiesBeforeTheService(t *testing.T) {
	path := "/admin/job-postings/" + uuid.NewString() + "/reject"
	for name, body := range map[string]string{
		"unknown field":      `{"reject_reason":"x","rule_ids":["JP-08"],"severity":"block"}`,
		"rules as text":      `{"reject_reason":"x","rule_ids":"JP-08"}`,
		"rules as numbers":   `{"reject_reason":"x","rule_ids":[8]}`,
		"two JSON documents": `{"reject_reason":"x","rule_ids":["JP-08"]}{}`,
		"no body":            ``,
	} {
		t.Run(name, func(t *testing.T) {
			svc := &fakeModeration{}
			if recorder := callModeration(svc, uuid.New(), path, body); recorder.Code != http.StatusBadRequest || svc.calls != 0 {
				t.Fatalf("status = %d calls = %d", recorder.Code, svc.calls)
			}
		})
	}
}

// A refused request must reach neither: calling a method of the embedded nil interface panics.
type unusedModerationRepository struct{ service.Repository }
type unusedModerationTexts struct{ service.TextStore }

// The real service behind the handler: a missing field reaches the client as a field issue.
func TestRejectNamesMissingFieldsInTheResponse(t *testing.T) {
	svc, err := service.New(unusedModerationRepository{}, unusedModerationTexts{}, nil)
	if err != nil {
		t.Fatal(err)
	}
	path := "/admin/job-postings/" + uuid.NewString() + "/reject"
	for name, tt := range map[string]struct {
		body string
		want []apperror.FieldIssue
	}{
		"no rules":     {`{"reject_reason":"Add the salary"}`, []apperror.FieldIssue{apperror.Field("rule_ids", "required")}},
		"null rules":   {`{"reject_reason":"Add the salary","rule_ids":null}`, []apperror.FieldIssue{apperror.Field("rule_ids", "required")}},
		"unknown rule": {`{"reject_reason":"Add the salary","rule_ids":["JP-77"]}`, []apperror.FieldIssue{apperror.Field("rule_ids", "invalid")}},
		"no reason":    {`{"rule_ids":["JP-08"]}`, []apperror.FieldIssue{apperror.Field("reject_reason", "required")}},
		"empty object": {`{}`, []apperror.FieldIssue{apperror.Field("reject_reason", "required"), apperror.Field("rule_ids", "required")}},
	} {
		t.Run(name, func(t *testing.T) {
			recorder := callModeration(svc, uuid.New(), path, tt.body)
			var decoded struct {
				Error struct {
					Code    string                `json:"code"`
					Details apperror.FieldDetails `json:"details"`
				} `json:"error"`
			}
			if err := json.Unmarshal(recorder.Body.Bytes(), &decoded); err != nil {
				t.Fatal(err)
			}
			if recorder.Code != http.StatusBadRequest || decoded.Error.Code != "VALIDATION_ERROR" || !reflect.DeepEqual(decoded.Error.Details.Fields, tt.want) {
				t.Fatalf("status = %d body = %s", recorder.Code, recorder.Body.String())
			}
		})
	}
}
