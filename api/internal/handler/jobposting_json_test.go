package handler

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
)

func TestJobPostingJSONSalaryErrors(t *testing.T) {
	for _, bodyType := range []struct {
		name   string
		decode func(*gin.Context) bool
	}{
		{"create", func(c *gin.Context) bool { return jobPostingJSON(c, &CreateJobPostingRequest{}) }},
		{"edit", func(c *gin.Context) bool { return jobPostingEditJSON(c, &domain.Edit{}) }},
	} {
		for _, tc := range []struct {
			payload string
			code    apperror.Code
		}{
			{`{"salary_min":2147483648}`, apperror.CodeJobPostingSalaryLimit},
			{`{"salary_max":12312312331}`, apperror.CodeJobPostingSalaryLimit},
			{`{"salary_max":1.25}`, apperror.CodeJobPostingSalaryInvalid},
			{`{"salary_min":"100"}`, apperror.CodeJobPostingSalaryInvalid},
			{`{"salary_min":`, apperror.CodeValidation},
		} {
			t.Run(bodyType.name+"/"+tc.payload, func(t *testing.T) {
				recorder := httptest.NewRecorder()
				c, _ := gin.CreateTestContext(recorder)
				c.Request = httptest.NewRequest(http.MethodPost, "/job-postings", strings.NewReader(tc.payload))
				c.Request.Header.Set("Content-Type", "application/json")
				if bodyType.decode(c) {
					t.Fatal("accepted invalid request")
				}
				var envelope response.Envelope
				if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); err != nil {
					t.Fatal(err)
				}
				if recorder.Code != http.StatusBadRequest || envelope.Error == nil || envelope.Error.Code != tc.code {
					t.Fatalf("expected 400 %s, got %d %s", tc.code, recorder.Code, recorder.Body.String())
				}
			})
		}
	}
}
