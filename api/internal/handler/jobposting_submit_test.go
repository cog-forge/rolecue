package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// submitService answers a submission the way the repository does for the policy version. Any other call panics.
type submitService struct {
	JobPostingService
	calls    int
	versions []string
	created  domain.CreateInput
}

func (s *submitService) Submit(_ context.Context, _ uuid.UUID, _ string, id uuid.UUID, version string) (domain.JobPosting, error) {
	s.calls++
	s.versions = append(s.versions, version)
	return domain.JobPosting{ID: id, RejectRuleIDs: []string{}, SalaryCurrency: domain.CurrencyUSD}, domain.CheckPolicyVersion(version)
}

func (s *submitService) Resubmit(ctx context.Context, recruiter uuid.UUID, role string, id uuid.UUID, version string) (domain.JobPosting, error) {
	return s.Submit(ctx, recruiter, role, id, version)
}

func (s *submitService) Create(_ context.Context, _ uuid.UUID, _ string, input domain.CreateInput) (domain.JobPosting, error) {
	s.created = input
	return domain.JobPosting{}, nil
}

func jobPostingRequest(t *testing.T, service JobPostingService, path, contentType, body string) (int, response.Envelope) {
	t.Helper()
	h := NewJobPostingHandler(service, nil, nil)
	router := gin.New()
	router.Use(func(c *gin.Context) {
		c.Set("auth.middleware.currentUser", authdomain.User{ID: uuid.New(), Role: "recruiter"})
	})
	router.POST("/job-postings", h.Create)
	router.POST("/job-postings/:id/submit", h.Submit)
	router.POST("/job-postings/:id/resubmit", h.Resubmit)
	request := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	if contentType != "" {
		request.Header.Set("Content-Type", contentType)
	}
	// Create extends the write deadline, which a plain recorder does not support.
	recorder := &deadlineWriter{ResponseRecorder: httptest.NewRecorder()}
	router.ServeHTTP(recorder, request)
	var envelope response.Envelope
	if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); err != nil {
		t.Fatalf("%s: %v", recorder.Body.String(), err)
	}
	return recorder.Code, envelope
}

func TestSubmissionNeedsTheCurrentPolicyVersion(t *testing.T) {
	const jsonType = "application/json"
	current := `{"policy_version":"` + postingpolicy.Version() + `"}`
	for _, action := range []string{"submit", "resubmit"} {
		for _, tt := range []struct {
			name, contentType, body string
			status                  int
			code                    apperror.Code
		}{
			{"current version", jsonType, current, http.StatusOK, ""},
			{"no body", "", "", http.StatusConflict, apperror.CodeJobPostingPolicyNotAccepted},
			{"no version", jsonType, `{}`, http.StatusConflict, apperror.CodeJobPostingPolicyNotAccepted},
			{"null version", jsonType, `{"policy_version":null}`, http.StatusConflict, apperror.CodeJobPostingPolicyNotAccepted},
			{"empty version", jsonType, `{"policy_version":""}`, http.StatusConflict, apperror.CodeJobPostingPolicyNotAccepted},
			{"old version", jsonType, `{"policy_version":"0.9"}`, http.StatusConflict, apperror.CodeJobPostingPolicyNotAccepted},
			{"unknown field", jsonType, `{"policy_version":"1.0","accepted":true}`, http.StatusBadRequest, apperror.CodeValidation},
			{"wrong type", jsonType, `{"policy_version":1}`, http.StatusBadRequest, apperror.CodeValidation},
			{"not JSON", jsonType, `policy`, http.StatusBadRequest, apperror.CodeValidation},
			{"two values", jsonType, current + current, http.StatusBadRequest, apperror.CodeValidation},
			{"form body", "application/x-www-form-urlencoded", "policy_version=1.0", http.StatusBadRequest, apperror.CodeValidation},
			{"too large", jsonType, `{"policy_version":"` + strings.Repeat("1", jobPostingSubmitBodyLimit) + `"}`, http.StatusBadRequest, apperror.CodeValidation},
		} {
			t.Run(action+"/"+tt.name, func(t *testing.T) {
				service := &submitService{}
				status, envelope := jobPostingRequest(t, service, "/job-postings/"+uuid.NewString()+"/"+action, tt.contentType, tt.body)
				if status != tt.status || (tt.code == "") != (envelope.Error == nil) || envelope.Error != nil && envelope.Error.Code != tt.code {
					t.Fatalf("got %d %+v, want %d %s", status, envelope.Error, tt.status, tt.code)
				}
				if tt.status == http.StatusBadRequest && service.calls != 0 {
					t.Fatal("a malformed body reached the service")
				}
			})
		}
	}
}

// The handler hands the salary to the service as sent: the service names every missing field.
func TestCreatePassesTheSalaryOn(t *testing.T) {
	body := func(salary string) string {
		return `{"title":"Backend Engineer","document_id":"` + uuid.NewString() + `","seniority_level":"mid",` + salary + `
			"required_avatar_id":"` + uuid.NewString() + `","required_voice_id":"` + uuid.NewString() + `",
			"requirements":[{"name":"Go","target":"tool","type":"required"}]}`
	}
	service := &submitService{}
	if status, envelope := jobPostingRequest(t, service, "/job-postings", "application/json",
		body(`"salary_min":0,"salary_max":20000000,"salary_currency":"VND",`)); status != http.StatusCreated {
		t.Fatalf("got %d %+v", status, envelope.Error)
	}
	if in := service.created; in.SalaryMin == nil || *in.SalaryMin != 0 || in.SalaryMax == nil || *in.SalaryMax != 20_000_000 || in.SalaryCurrency != domain.CurrencyVND {
		t.Fatalf("salary = %v - %v %q", in.SalaryMin, in.SalaryMax, in.SalaryCurrency)
	}
	if status, envelope := jobPostingRequest(t, service, "/job-postings", "application/json", body("")); status != http.StatusCreated {
		t.Fatalf("the handler answered a missing salary itself: %d %+v", status, envelope.Error)
	}
	if in := service.created; in.SalaryMin != nil || in.SalaryMax != nil || in.SalaryCurrency != "" {
		t.Fatalf("salary = %v - %v %q, want none", in.SalaryMin, in.SalaryMax, in.SalaryCurrency)
	}
}
