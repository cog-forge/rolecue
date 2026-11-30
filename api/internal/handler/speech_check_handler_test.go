package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/runtime"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// speechStub records what the handler passed on and answers with the configured result.
type speechStub struct {
	result runtime.SpeechResult
	err    error
	calls  int
	mime   string
	size   int
}

func (s *speechStub) Check(_ context.Context, mimeType string, data []byte) (runtime.SpeechResult, error) {
	s.calls++
	s.mime, s.size = mimeType, len(data)
	return s.result, s.err
}

func speechRouter(stub *speechStub, user *authdomain.User) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		if user != nil {
			c.Set("auth.middleware.currentUser", *user)
		}
	})
	r.POST("/interviews/speech-check", NewSpeechCheckHandler(stub).Check)
	return r
}

func speechPost(r *gin.Engine, contentType string, body []byte) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "/interviews/speech-check", bytes.NewReader(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

type speechEnvelope struct {
	Success bool `json:"success"`
	Data    struct {
		Status string  `json:"status"`
		Text   *string `json:"text"`
	} `json:"data"`
	Error struct {
		Code string `json:"code"`
	} `json:"error"`
}

func speechBody(t *testing.T, w *httptest.ResponseRecorder) speechEnvelope {
	t.Helper()
	var env speechEnvelope
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("response is not JSON: %v: %s", err, w.Body.String())
	}
	return env
}

func candidate() *authdomain.User { return &authdomain.User{ID: uuid.New(), Role: "candidate"} }

func TestSpeechCheckReturnsTheTranscript(t *testing.T) {
	stub := &speechStub{result: runtime.SpeechResult{Status: runtime.SpeechOK, Text: "hello there"}}
	w := speechPost(speechRouter(stub, candidate()), "audio/webm;codecs=opus", []byte("audio"))
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", w.Code, w.Body.String())
	}
	env := speechBody(t, w)
	if !env.Success || env.Data.Status != "ok" || env.Data.Text == nil || *env.Data.Text != "hello there" {
		t.Fatalf("body = %s", w.Body.String())
	}
	if stub.mime != "audio/webm;codecs=opus" || stub.size != 5 {
		t.Fatalf("checker got %q and %d bytes", stub.mime, stub.size)
	}
}

func TestSpeechCheckOmitsTextWithoutSpeech(t *testing.T) {
	for _, status := range []runtime.SpeechStatus{runtime.SpeechNoSpeech, runtime.SpeechUnavailable} {
		stub := &speechStub{result: runtime.SpeechResult{Status: status, Text: "must not leak"}}
		w := speechPost(speechRouter(stub, candidate()), "audio/webm", []byte("audio"))
		if w.Code != http.StatusOK {
			t.Fatalf("%s: status = %d", status, w.Code)
		}
		if strings.Contains(w.Body.String(), "must not leak") || speechBody(t, w).Data.Status != string(status) {
			t.Fatalf("%s: body = %s", status, w.Body.String())
		}
	}
}

func TestSpeechCheckRefusals(t *testing.T) {
	big := bytes.Repeat([]byte("a"), MaxSpeechCheckBytes+1)
	for name, tc := range map[string]struct {
		user   *authdomain.User
		ctype  string
		body   []byte
		err    error
		status int
		code   string
		called bool
	}{
		"no user":            {nil, "audio/webm", []byte("a"), nil, http.StatusUnauthorized, "INVALID_TOKEN", false},
		"not a candidate":    {&authdomain.User{ID: uuid.New(), Role: "recruiter"}, "audio/webm", []byte("a"), nil, http.StatusForbidden, "FORBIDDEN", false},
		"empty body":         {candidate(), "audio/webm", nil, nil, http.StatusBadRequest, "VALIDATION_ERROR", false},
		"no content type":    {candidate(), "", []byte("a"), nil, http.StatusBadRequest, "VALIDATION_ERROR", false},
		"too large":          {candidate(), "audio/webm", big, nil, http.StatusBadRequest, "VALIDATION_ERROR", false},
		"unusable audio":     {candidate(), "audio/webm", []byte("a"), runtime.ErrSpeechAudio, http.StatusBadRequest, "VALIDATION_ERROR", true},
		"unexpected failure": {candidate(), "audio/webm", []byte("a"), context.DeadlineExceeded, http.StatusInternalServerError, "INTERNAL_ERROR", true},
	} {
		t.Run(name, func(t *testing.T) {
			stub := &speechStub{err: tc.err}
			w := speechPost(speechRouter(stub, tc.user), tc.ctype, tc.body)
			if w.Code != tc.status {
				t.Fatalf("status = %d, want %d: %s", w.Code, tc.status, w.Body.String())
			}
			if got := speechBody(t, w).Error.Code; got != tc.code {
				t.Fatalf("code = %q, want %q", got, tc.code)
			}
			if (stub.calls == 1) != tc.called {
				t.Fatalf("checker called %d times, want called=%v", stub.calls, tc.called)
			}
		})
	}
}
