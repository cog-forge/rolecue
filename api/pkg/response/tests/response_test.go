package tests

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
)

func TestError(t *testing.T) {
	cause := errors.New("private password/database details")
	for _, tc := range []struct {
		name   string
		code   apperror.Code
		status int
	}{
		{"credentials", apperror.CodeInvalidCredentials, http.StatusUnauthorized},
		{"account missing", apperror.CodeAccountNotFound, http.StatusNotFound},
		{"account locked", apperror.CodeAccountLocked, http.StatusForbidden},
		{"token", apperror.CodeInvalidToken, http.StatusUnauthorized},
		{"validation", apperror.CodeValidation, http.StatusBadRequest},
		{"evaluation attempts", apperror.CodeEvaluationAttemptsExceeded, http.StatusConflict},
		{"rate limited", apperror.CodeRateLimited, http.StatusTooManyRequests},
		{"JD input", apperror.CodeInvalidJDInput, http.StatusBadRequest},
		{"JD short", apperror.CodeJDTooShort, http.StatusBadRequest},
		{"JD long", apperror.CodeJDTooLong, http.StatusBadRequest},
		{"JD missing", apperror.CodeJDNotFound, http.StatusNotFound},
		{"roadmap item missing", apperror.CodeRoadmapItemNotFound, http.StatusNotFound},
		{"JD in use", apperror.CodeJDInUse, http.StatusConflict},
		{"avatar missing", apperror.CodeAvatarNotFound, http.StatusNotFound},
		{"avatar in use", apperror.CodeAvatarInUse, http.StatusConflict},
		{"avatar asset unavailable", apperror.CodeAvatarAssetUnavailable, http.StatusServiceUnavailable},
		{"inventory full", apperror.CodeInventoryFull, http.StatusConflict},
		{"coin transfer key invalid", apperror.CodeCoinTransferKeyInvalid, http.StatusBadRequest},
		{"coin transfer key conflict", apperror.CodeCoinTransferKeyConflict, http.StatusConflict},
		{"coin recipient balance limit", apperror.CodeCoinRecipientBalanceLimit, http.StatusConflict},
		{"source oversized", apperror.CodeAvatarSourceTooLarge, http.StatusRequestEntityTooLarge},
		{"source unsupported", apperror.CodeAvatarSourceUnsupported, http.StatusUnprocessableEntity},
		{"converter unavailable", apperror.CodeAvatarConverterUnavailable, http.StatusServiceUnavailable},
		{"extraction", apperror.CodeExtractionFailed, http.StatusBadGateway},
		{"invalid output", apperror.CodeInvalidExtractionOutput, http.StatusBadGateway},
		{"not a job description", apperror.CodeNotJobDescription, http.StatusUnprocessableEntity},
		{"unsupported role", apperror.CodeUnsupportedRole, http.StatusUnprocessableEntity},
		{"unchanged posting", apperror.CodeJobPostingUnchanged, http.StatusConflict},
		{"nothing to retry", apperror.CodeEvaluationNotRetryable, http.StatusConflict},
		{"posting missing", apperror.CodeJobPostingNotFound, http.StatusNotFound},
		{"voice missing", apperror.CodeVoiceNotFound, http.StatusNotFound},
		{"question missing", apperror.CodeCoreQuestionNotFound, http.StatusNotFound},
		{"bank exists", apperror.CodeQuestionBankExists, http.StatusConflict},
		{"bank locked", apperror.CodeQuestionBankLocked, http.StatusConflict},
		{"question in use", apperror.CodeCoreQuestionInUse, http.StatusConflict},
		{"requirements unconfirmed", apperror.CodeRequirementsNotConfirmed, http.StatusConflict},
		{"question generation", apperror.CodeQuestionGenerationFailed, http.StatusBadGateway},
		{"invalid question output", apperror.CodeInvalidQuestionGenerationOutput, http.StatusBadGateway},
		{"question bank unavailable", apperror.CodeQuestionBankUnavailable, http.StatusServiceUnavailable},
		{"ai service busy", apperror.CodeAIServiceBusy, http.StatusServiceUnavailable},
		{"posting not pending", apperror.CodeJobPostingNotPending, http.StatusConflict},
		{"posting changed", apperror.CodeJobPostingChanged, http.StatusConflict},
		{"guideline version conflict", apperror.CodeGuidelineVersionConflict, http.StatusConflict},
		{"bank not ready", apperror.CodeQuestionBankNotReady, http.StatusConflict},
		{"bank coverage insufficient", apperror.CodeQuestionBankCoverageInsufficient, http.StatusConflict},
		{"requirements locked", apperror.CodeJobPostingRequirementsLocked, http.StatusConflict},
		{"posting not editable", apperror.CodeJobPostingNotEditable, http.StatusConflict},
		{"posting text locked", apperror.CodeJobPostingTextLocked, http.StatusConflict},
		{"posting not rejected", apperror.CodeJobPostingNotRejected, http.StatusConflict},
		{"evaluation metric unknown", apperror.CodeEvaluationMetricUnknown, http.StatusBadRequest},
		{"evaluation metric duplicate", apperror.CodeEvaluationMetricDuplicate, http.StatusBadRequest},
		{"evaluation weight invalid", apperror.CodeEvaluationWeightInvalid, http.StatusBadRequest},
		{"evaluation weight total mismatch", apperror.CodeEvaluationWeightTotalMismatch, http.StatusBadRequest},
		{"evaluation weights locked", apperror.CodeEvaluationWeightsLocked, http.StatusConflict},
		{"application missing", apperror.CodeApplicationNotFound, http.StatusNotFound},
		{"listing edit required", apperror.CodeMarketplaceEditRequired, http.StatusConflict},
		{"interview in progress", apperror.CodeInterviewInProgress, http.StatusConflict},
		{"application not pending", apperror.CodeApplicationNotPending, http.StatusConflict},
		{"application not eligible", apperror.CodeApplicationNotEligible, http.StatusConflict},
		{"intake not open", apperror.CodeIntakeNotOpen, http.StatusConflict},
		{"capacity not funded", apperror.CodeInterviewCapacityNotFunded, http.StatusConflict},
		{"capacity full", apperror.CodeInterviewCapacityFull, http.StatusConflict},
		{"setup not ready", apperror.CodeSetupNotReady, http.StatusConflict},
		{"internal", apperror.CodeInternal, http.StatusInternalServerError},
		{"unknown code", apperror.Code("FUTURE_CODE"), http.StatusInternalServerError},
	} {
		for _, wrapped := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/wrapped=%t", tc.name, wrapped), func(t *testing.T) {
				var err error = apperror.Wrap(tc.code, "public message", cause)
				if wrapped {
					err = fmt.Errorf("private service context: %w", err)
				}
				assertResponse(t, err, tc.status, tc.code, "public message")
			})
		}
	}
	for name, err := range map[string]error{
		"plain cause": cause,
		"nil":         nil,
		"typed nil":   (*apperror.AppError)(nil),
	} {
		t.Run(name, func(t *testing.T) {
			assertResponse(t, err, http.StatusInternalServerError, apperror.CodeInternal, "something wrong happen")
		})
	}
	t.Run("constructor without cause", func(t *testing.T) {
		assertResponse(t, apperror.New(apperror.CodeValidation, "invalid input"), http.StatusBadRequest, apperror.CodeValidation, "invalid input")
	})
}

func TestErrorDetails(t *testing.T) {
	shared := apperror.New(apperror.CodeSetupNotReady, "not ready")
	details := map[string]any{"blockers": []map[string]string{{"code": "avatar_required", "field": "avatar"}}}
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	response.Error(ctx, shared.WithDetails(details))
	var body struct {
		Error struct {
			Code    string `json:"code"`
			Details struct {
				Blockers []struct{ Code, Field string } `json:"blockers"`
			} `json:"details"`
		} `json:"error"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Error.Code != "SETUP_NOT_READY" || len(body.Error.Details.Blockers) != 1 || body.Error.Details.Blockers[0].Code != "avatar_required" {
		t.Fatalf("body = %s", recorder.Body.String())
	}
	if shared.Details != nil {
		t.Fatal("WithDetails changed the shared error")
	}
	// An error without details sends no details key.
	recorder = httptest.NewRecorder()
	ctx, _ = gin.CreateTestContext(recorder)
	response.Error(ctx, shared)
	if strings.Contains(recorder.Body.String(), "details") {
		t.Fatalf("body = %s", recorder.Body.String())
	}
}

func assertResponse(t *testing.T, err error, status int, code apperror.Code, message string) {
	t.Helper()
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	response.Error(ctx, err)
	if recorder.Code != status {
		t.Fatalf("status = %d, want %d; body = %s", recorder.Code, status, recorder.Body.String())
	}
	var body response.Envelope
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		t.Fatalf("invalid JSON: %v", err)
	}
	if body.Success || body.Data != nil || body.Error == nil || body.Error.Code != code || body.Error.Message != message {
		t.Fatalf("unexpected envelope: %+v; body = %s", body, recorder.Body.String())
	}
	if strings.Contains(recorder.Body.String(), "private") || strings.Contains(recorder.Body.String(), "database") {
		t.Fatalf("internal cause leaked: %s", recorder.Body.String())
	}
}

func TestJobPostingInputInvalidNamesTheField(t *testing.T) {
	index := 2
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	response.Error(ctx, domain.InputInvalid(domain.InputIssue{Field: domain.FieldRequirements, Index: &index, Reason: domain.ReasonNoLetter}))
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", recorder.Code)
	}
	var body struct {
		Error struct {
			Code    string `json:"code"`
			Details struct {
				Field  string `json:"field"`
				Index  *int   `json:"index"`
				Reason string `json:"reason"`
			} `json:"details"`
		} `json:"error"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	d := body.Error.Details
	if body.Error.Code != "JOB_POSTING_INPUT_INVALID" || d.Field != "requirements" || d.Index == nil || *d.Index != 2 || d.Reason != "no_letter" {
		t.Fatalf("body = %s", recorder.Body.String())
	}
	// The refinement note has no index.
	recorder = httptest.NewRecorder()
	ctx, _ = gin.CreateTestContext(recorder)
	response.Error(ctx, domain.InputInvalid(domain.InputIssue{Field: domain.FieldRefinementNote, Reason: domain.ReasonInjection}))
	if strings.Contains(recorder.Body.String(), `"index"`) {
		t.Fatalf("body = %s", recorder.Body.String())
	}
}
