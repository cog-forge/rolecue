package handler

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestBoardSalaryFilter(t *testing.T) {
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("GET", "/job-board?min_salary=1000&sort=salary_desc", nil)
	filter, ok := jobBoardFilter(c)
	if !ok || filter.MinSalary == nil || *filter.MinSalary != 1000 || filter.Sort != "salary_desc" {
		t.Fatalf("salary filters lost: %+v", filter)
	}
}
