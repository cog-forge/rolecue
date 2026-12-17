package service

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// Step-up checks for actions that cannot be undone. The password hash and the TOTP secret stay in the auth
// service: these forward the signed-in request's cookies to its own verification endpoints, with the trusted
// Origin it requires and the client address its per-IP rate limit is keyed on.

// VerifyPassword checks the current password of the session's user.
func (v *HTTPVerifier) VerifyPassword(ctx context.Context, incoming *http.Request, password string) error {
	return v.stepUp(ctx, incoming, "/api/auth/verify-password", map[string]string{"password": password})
}

// VerifyTOTP checks a current authenticator code of the session's user. Call it only for a user with
// two-factor already enabled: on an unfinished enrolment the same endpoint would complete it.
func (v *HTTPVerifier) VerifyTOTP(ctx context.Context, incoming *http.Request, code string) error {
	return v.stepUp(ctx, incoming, "/api/auth/two-factor/verify-totp", map[string]string{"code": code})
}

// SessionStartedAt is when the session of the request was created, which is when the person last signed in.
func (v *HTTPVerifier) SessionStartedAt(ctx context.Context, incoming *http.Request) (time.Time, error) {
	session, err := v.Verify(ctx, incoming)
	if err != nil {
		return time.Time{}, apperror.Wrap(apperror.CodeAuthUnavailable, "could not check your sign-in", err)
	}
	return session.CreatedAt, nil
}

func (v *HTTPVerifier) stepUp(ctx context.Context, incoming *http.Request, path string, payload map[string]string) (err error) {
	unavailable := func(cause error) error {
		return apperror.Wrap(apperror.CodeAuthUnavailable, "could not check your identity, please try again", cause)
	}
	if v.cfg.Timeout <= 0 || v.cfg.URL == "" || incoming == nil {
		return unavailable(nil)
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return unavailable(err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, v.cfg.URL+path, bytes.NewReader(body))
	if err != nil {
		return unavailable(err)
	}
	for _, cookie := range incoming.Cookies() {
		if v.authCookieName(cookie.Name) {
			req.AddCookie(cookie)
		}
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", incoming.Header.Get("Origin"))
	for _, forwarded := range incoming.Header.Values("X-Forwarded-For") {
		req.Header.Add("X-Forwarded-For", forwarded)
	}

	// The path is safe to log; the payload never is.
	done := logger.Start(ctx, "auth.step_up", logger.String("path", path))
	defer func() { done(err) }()

	resp, err := v.client.Do(req)
	if err != nil {
		return unavailable(err)
	}
	defer func() { _ = resp.Body.Close() }()
	var answer struct {
		Code string `json:"code"`
	}
	_ = json.NewDecoder(io.LimitReader(resp.Body, 64*1024)).Decode(&answer)
	switch {
	case resp.StatusCode == http.StatusOK:
		return nil
	case resp.StatusCode == http.StatusTooManyRequests:
		return apperror.New(apperror.CodeRateLimited, "too many attempts, wait a minute and try again")
	case answer.Code == "INVALID_PASSWORD" || answer.Code == "INVALID_CODE" || answer.Code == "TOTP_NOT_ENABLED":
		return apperror.New(apperror.CodeReauthFailed, "the password or code is not correct")
	case resp.StatusCode == http.StatusUnauthorized:
		return apperror.New(apperror.CodeInvalidToken, "authentication required")
	}
	return unavailable(nil)
}
