package handler

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestBoardSalaryCurrencyFilter(t *testing.T) {
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("GET", "/job-board?salary_currency=USD&min_salary=1000&sort=salary_desc", nil)
	filter, ok := jobBoardFilter(c)
	if !ok || filter.SalaryCurrency == nil || *filter.SalaryCurrency != "USD" || filter.MinSalary == nil ||
		*filter.MinSalary != 1000 || filter.Sort != "salary_desc" {
		t.Fatalf("salary filters lost: %+v", filter)
	}
	c, _ = gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("GET", "/job-board?salary_currency=USD&salary_currency=VND", nil)
	if _, ok := jobBoardFilter(c); ok {
		t.Error("accepted a repeated salary_currency")
	}
}
