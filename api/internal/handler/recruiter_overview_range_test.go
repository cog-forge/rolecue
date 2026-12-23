package handler

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestOverviewRangeParams(t *testing.T) {
	cases := map[string]struct{ custom, ok bool }{
		"":       {false, true},
		"days=7": {false, true},
		"from=2026-12-01T00:00:00Z&to=2026-12-08T00:00:00Z":        {true, true},
		"from=2026-12-01T00:00:00Z":                                {false, false},
		"from=nope&to=2026-12-08T00:00:00Z":                        {false, false},
		"from=2026-12-01T00:00:00Z&to=2026-12-08T00:00:00Z&days=7": {false, false},
	}
	for query, want := range cases {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest("GET", "/recruiter/overview?"+query, nil)
		_, _, custom, ok := overviewRange(c)
		if custom != want.custom || ok != want.ok {
			t.Errorf("%q: custom=%v ok=%v, want %+v", query, custom, ok, want)
		}
	}
}
