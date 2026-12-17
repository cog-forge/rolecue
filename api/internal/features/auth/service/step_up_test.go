package service

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

func stepUpRequest() *http.Request {
	req := verifierRequest()
	req.Header.Set("Origin", "https://app.example.test")
	req.Header.Set("X-Forwarded-For", "203.0.113.7, 198.51.100.1")
	req.AddCookie(&http.Cookie{Name: "unrelated", Value: "not-forwarded"})
	return req
}

// The auth service's answers below are the ones Better Auth 1.7.7 gives on these endpoints.
func TestStepUpForwardsTheSessionAndClassifiesTheAnswer(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		body   string
		want   apperror.Code
	}{
		{"accepted", http.StatusOK, `{"status":true}`, ""},
		{"wrong password", http.StatusBadRequest, `{"code":"INVALID_PASSWORD"}`, apperror.CodeReauthFailed},
		{"wrong code", http.StatusUnauthorized, `{"code":"INVALID_CODE"}`, apperror.CodeReauthFailed},
		{"rate limited", http.StatusTooManyRequests, `{}`, apperror.CodeRateLimited},
		{"session gone", http.StatusUnauthorized, `{"code":"UNAUTHORIZED"}`, apperror.CodeInvalidToken},
		{"origin refused", http.StatusForbidden, `{"code":"INVALID_ORIGIN"}`, apperror.CodeAuthUnavailable},
		{"broken", http.StatusInternalServerError, ``, apperror.CodeAuthUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var seen *http.Request
			var sent string
			v, _ := verifierFor(t, func(w http.ResponseWriter, r *http.Request) {
				raw, _ := io.ReadAll(r.Body)
				seen, sent = r, string(raw)
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			})

			err := v.VerifyPassword(context.Background(), stepUpRequest(), "pass-word-123")

			if tc.want == "" && err != nil || tc.want != "" && !apperror.IsCode(err, tc.want) {
				t.Fatalf("err = %v, want %q", err, tc.want)
			}
			if seen.Method != http.MethodPost || seen.URL.Path != "/api/auth/verify-password" || sent != `{"password":"pass-word-123"}` {
				t.Fatalf("sent %s %s %s", seen.Method, seen.URL.Path, sent)
			}
			if seen.Header.Get("Origin") != "https://app.example.test" || seen.Header.Get("X-Forwarded-For") != "203.0.113.7, 198.51.100.1" {
				t.Fatalf("headers %v", seen.Header)
			}
			if _, err := seen.Cookie("unrelated"); err == nil {
				t.Fatal("a cookie that is not an auth cookie reached the auth service")
			}
		})
	}
}

func TestVerifyTOTPPostsTheCode(t *testing.T) {
	var path, sent string
	v, _ := verifierFor(t, func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		path, sent = r.URL.Path, string(raw)
		_, _ = io.WriteString(w, `{}`)
	})
	if err := v.VerifyTOTP(context.Background(), stepUpRequest(), "123456"); err != nil {
		t.Fatal(err)
	}
	if path != "/api/auth/two-factor/verify-totp" || sent != `{"code":"123456"}` {
		t.Fatalf("sent %s %s", path, sent)
	}
}

func TestSessionStartedAtReadsTheSignInTime(t *testing.T) {
	id := uuid.New()
	signedIn := time.Date(2026, 12, 16, 8, 30, 0, 0, time.UTC)
	v, _ := verifierFor(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = fmt.Fprintf(w, `{"user":{"id":%q},"session":{"id":%q,"userId":%q,"expiresAt":%q,"createdAt":%q}}`,
			id, uuid.New(), id, time.Now().Add(time.Hour).UTC().Format(time.RFC3339), signedIn.Format(time.RFC3339))
	})
	got, err := v.SessionStartedAt(context.Background(), stepUpRequest())
	if err != nil || !got.Equal(signedIn) {
		t.Fatalf("started at %s, err %v", got, err)
	}
}
