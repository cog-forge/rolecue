package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/videoanalysis/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type videoAnalysisSpy struct {
	getCalls, requestCalls int
	userID, postingID, app uuid.UUID
	role                   string
	err                    error
}

func (s *videoAnalysisSpy) Get(_ context.Context, userID uuid.UUID, role string, postingID, appID uuid.UUID) (domain.AnalysisState, error) {
	s.getCalls++
	s.userID, s.role, s.postingID, s.app = userID, role, postingID, appID
	return domain.AnalysisState{Available: true}, s.err
}

func (s *videoAnalysisSpy) Request(_ context.Context, userID uuid.UUID, role string, postingID, appID uuid.UUID) (domain.Analysis, error) {
	s.requestCalls++
	s.userID, s.role, s.postingID, s.app = userID, role, postingID, appID
	return domain.Analysis{Status: domain.StatusQueued, Attempts: 1, MaxAttempts: domain.MaxAttempts, Events: []domain.AnalysisEvent{}}, s.err
}

func videoAnalysisRouter(user authdomain.User, service VideoAnalysisService) *gin.Engine {
	r := gin.New()
	auth := middleware.RequireAuth(onboardingSession{user}, config.CORSConfig{AllowOrigins: []string{"http://localhost:3000"}})
	h := NewVideoAnalysisHandler(service)
	r.GET("/job-postings/:id/applications/:applicationId/video-analysis", auth, h.Get)
	r.POST("/job-postings/:id/applications/:applicationId/video-analysis", auth, h.Request)
	return r
}

func TestVideoAnalysisUsesSessionAndPathIDs(t *testing.T) {
	gin.SetMode(gin.TestMode)
	user := authdomain.User{ID: uuid.New(), Role: "recruiter"}
	postingID, appID := uuid.New(), uuid.New()
	path := "/job-postings/" + postingID.String() + "/applications/" + appID.String() + "/video-analysis"
	spy := &videoAnalysisSpy{}
	r := videoAnalysisRouter(user, spy)

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
	if w.Code != http.StatusOK || spy.getCalls != 1 || spy.userID != user.ID || spy.role != "recruiter" || spy.postingID != postingID || spy.app != appID {
		t.Fatalf("get: code = %d, spy = %+v", w.Code, spy)
	}
	var got struct {
		Data domain.AnalysisState `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || !got.Data.Available {
		t.Fatalf("get body: %s, err = %v", w.Body, err)
	}

	w, envelope := screeningRequest(r, path, "", "")
	if w.Code != http.StatusOK || spy.requestCalls != 1 || envelope.Data == nil {
		t.Fatalf("request: code = %d, spy = %+v, body = %s", w.Code, spy, w.Body)
	}
}

func TestVideoAnalysisRefusesBadIDsBeforeTheService(t *testing.T) {
	gin.SetMode(gin.TestMode)
	spy := &videoAnalysisSpy{}
	r := videoAnalysisRouter(authdomain.User{ID: uuid.New(), Role: "recruiter"}, spy)
	for _, path := range []string{
		"/job-postings/not-a-uuid/applications/" + uuid.NewString() + "/video-analysis",
		"/job-postings/" + uuid.NewString() + "/applications/not-a-uuid/video-analysis",
	} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		if w.Code != http.StatusBadRequest {
			t.Errorf("%s: code = %d, want 400", path, w.Code)
		}
	}
	if spy.getCalls != 0 {
		t.Error("the service must not be called")
	}
}

func TestVideoAnalysisMapsServiceErrors(t *testing.T) {
	gin.SetMode(gin.TestMode)
	postingID, appID := uuid.New(), uuid.New()
	path := "/job-postings/" + postingID.String() + "/applications/" + appID.String() + "/video-analysis"
	for err, want := range map[error]int{
		domain.ErrUnavailable:         http.StatusServiceUnavailable,
		domain.ErrNoRecording:         http.StatusConflict,
		domain.ErrAttemptsExceeded:    http.StatusConflict,
		domain.ErrApplicationNotFound: http.StatusNotFound,
	} {
		r := videoAnalysisRouter(authdomain.User{ID: uuid.New(), Role: "recruiter"}, &videoAnalysisSpy{err: err})
		w, _ := screeningRequest(r, path, "", "")
		if w.Code != want {
			t.Errorf("%v: code = %d, want %d", err, w.Code, want)
		}
	}
}
