package handler

import (
	"fmt"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestPostingFundingAndSubmissionFilters(t *testing.T) {
	for _, query := range []string{"funded=false", "funded=true", "review_submitted=false", "review_submitted=true"} {
		t.Run(query, func(t *testing.T) {
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Request = httptest.NewRequest("GET", "/job-postings?"+query, nil)
			filter, ok := jobPostingFilter(c)
			if !ok {
				t.Fatal("valid boolean filter rejected")
			}
			value := filter.Funded
			if query[0] == 'r' {
				value = filter.ReviewSubmitted
			}
			if value == nil || *value != (query[len(query)-4:] == "true") {
				t.Fatalf("filter was not preserved: %+v", filter)
			}
		})
	}
	for _, query := range []string{"funded=maybe", "funded=", "funded=true&funded=false", "review_submitted=1", "review_submitted=false&review_submitted=true"} {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest("GET", "/job-postings?"+query, nil)
		if _, ok := jobPostingFilter(c); ok {
			t.Errorf("accepted invalid filter %s", query)
		}
	}
}

func TestPostingStatusFilterRepeats(t *testing.T) {
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("GET", "/job-postings?status=open&status=intake_closed&status=closed", nil)
	filter, ok := jobPostingFilter(c)
	if !ok {
		t.Fatal("repeated status filter rejected")
	}
	if got := fmt.Sprint(filter.Statuses); got != "[open intake_closed closed]" {
		t.Fatalf("statuses = %s", got)
	}
	for _, query := range []string{"status=archived", "status=open&status=archived", "status="} {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest("GET", "/job-postings?"+query, nil)
		if _, ok := jobPostingFilter(c); ok {
			t.Errorf("accepted invalid status filter %s", query)
		}
	}
}

func TestPostingWithdrawnFilter(t *testing.T) {
	for raw, want := range map[string]bool{"true": true, "false": false} {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest("GET", "/job-postings?withdrawn="+raw, nil)
		filter, ok := jobPostingFilter(c)
		if !ok || filter.Withdrawn == nil || *filter.Withdrawn != want {
			t.Fatalf("withdrawn=%s not preserved: %+v", raw, filter)
		}
	}
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("GET", "/job-postings?withdrawn=maybe", nil)
	if _, ok := jobPostingFilter(c); ok {
		t.Error("accepted withdrawn=maybe")
	}
}
