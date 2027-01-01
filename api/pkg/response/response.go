package response

import (
	"context"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"go.uber.org/zap"

	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

type Envelope struct {
	Success bool        `json:"success"`
	Data    interface{} `json:"data,omitempty"`
	Error   *ErrorBody  `json:"error,omitempty"`
}

type ErrorBody struct {
	Code    apperror.Code `json:"code"`
	Message string        `json:"message"`
	// Details is present only for errors that carry client-safe structured data, such as SETUP_NOT_READY.
	// An error that refuses request fields (VALIDATION_ERROR and some feature codes) carries
	// {"fields": [{"field", "index"?, "reason", "params"?}]}: every refused field, by its JSON name ("list.property"
	// with "index" for a list item), why ("required", "too_long", ...) and the numbers for the message.
	// JOB_POSTING_INPUT_INVALID also keeps its top-level "field", "index" and "reason".
	Details any `json:"details,omitempty"`
}

var httpStatusByCode = map[apperror.Code]int{
	apperror.CodeInvalidPDF:                       http.StatusBadRequest,
	apperror.CodePDFNoText:                        http.StatusBadRequest,
	apperror.CodeCVLooksWrong:                     http.StatusConflict,
	apperror.CodePriceChanged:                     http.StatusConflict,
	apperror.CodePDFTooLarge:                      http.StatusRequestEntityTooLarge,
	apperror.CodePDFUnavailable:                   http.StatusServiceUnavailable,
	apperror.CodeDocumentStorage:                  http.StatusBadGateway,
	apperror.CodeRoleConflict:                     http.StatusConflict,
	apperror.CodeInventoryFull:                    http.StatusConflict,
	apperror.CodeAvatarSourceTooLarge:             http.StatusRequestEntityTooLarge,
	apperror.CodeAvatarSourceUnsupported:          http.StatusUnprocessableEntity,
	apperror.CodeAvatarVRMInvalid:                 http.StatusUnprocessableEntity,
	apperror.CodeAvatarConverterUnavailable:       http.StatusServiceUnavailable,
	apperror.CodeAvatarConversionFailed:           http.StatusBadGateway,
	apperror.CodeAvatarConversionTimeout:          http.StatusGatewayTimeout,
	apperror.CodeAvatarConversionQuota:            http.StatusTooManyRequests,
	apperror.CodeAvatarPersistenceFailed:          http.StatusServiceUnavailable,
	apperror.CodeAvatarNotFound:                   http.StatusNotFound,
	apperror.CodeAvatarInUse:                      http.StatusConflict,
	apperror.CodeAvatarAssetUnavailable:           http.StatusServiceUnavailable,
	apperror.CodeMarketplaceListingNotFound:       http.StatusNotFound,
	apperror.CodeMarketplaceAssetNotEligible:      http.StatusUnprocessableEntity,
	apperror.CodeMarketplaceAssetNotReady:         http.StatusConflict,
	apperror.CodeMarketplaceConsentMissing:        http.StatusConflict,
	apperror.CodeJobPostingDurationTooShort:       http.StatusConflict,
	apperror.CodeAIFeatureDisabled:                http.StatusServiceUnavailable,
	apperror.CodeMarketplaceListingExists:         http.StatusConflict,
	apperror.CodeMarketplaceListingStale:          http.StatusConflict,
	apperror.CodeMarketplaceInvalidTransition:     http.StatusConflict,
	apperror.CodeMarketplaceListingUnavailable:    http.StatusConflict,
	apperror.CodeMarketplacePriceChanged:          http.StatusConflict,
	apperror.CodeMarketplaceAlreadyOwned:          http.StatusConflict,
	apperror.CodeMarketplaceOwnListing:            http.StatusConflict,
	apperror.CodeJDInUse:                          http.StatusConflict,
	apperror.CodeJDNotFound:                       http.StatusNotFound,
	apperror.CodeInvalidJDInput:                   http.StatusBadRequest,
	apperror.CodeJDTooShort:                       http.StatusBadRequest,
	apperror.CodeJDTooLong:                        http.StatusBadRequest,
	apperror.CodeExtractionFailed:                 http.StatusBadGateway,
	apperror.CodeInvalidExtractionOutput:          http.StatusBadGateway,
	apperror.CodeNotJobDescription:                http.StatusUnprocessableEntity,
	apperror.CodeEvaluationNotRetryable:           http.StatusConflict,
	apperror.CodeJobPostingUnchanged:              http.StatusConflict,
	apperror.CodeUnsupportedRole:                  http.StatusUnprocessableEntity,
	apperror.CodeJobPostingNotFound:               http.StatusNotFound,
	apperror.CodeVoiceNotFound:                    http.StatusNotFound,
	apperror.CodeAICallNotFound:                   http.StatusNotFound,
	apperror.CodeVoiceSyncFailed:                  http.StatusBadGateway,
	apperror.CodeVoiceProviderUnavailable:         http.StatusServiceUnavailable,
	apperror.CodeCoreQuestionNotFound:             http.StatusNotFound,
	apperror.CodeQuestionBankExists:               http.StatusConflict,
	apperror.CodeQuestionBankLocked:               http.StatusConflict,
	apperror.CodeCoreQuestionInUse:                http.StatusConflict,
	apperror.CodeCoreQuestionDuplicate:            http.StatusConflict,
	apperror.CodeQuestionContentLength:            http.StatusBadRequest,
	apperror.CodeQuestionTopicDepthLimit:          http.StatusBadRequest,
	apperror.CodeQuestionTopicNameLength:          http.StatusBadRequest,
	apperror.CodeRequirementsNotConfirmed:         http.StatusConflict,
	apperror.CodeQuestionGenerationFailed:         http.StatusBadGateway,
	apperror.CodeInvalidQuestionGenerationOutput:  http.StatusBadGateway,
	apperror.CodeQuestionBankUnavailable:          http.StatusServiceUnavailable,
	apperror.CodeDraftCheckUnavailable:            http.StatusServiceUnavailable,
	apperror.CodeReusableQuestionNotFound:         http.StatusNotFound,
	apperror.CodeQuestionBankStale:                http.StatusConflict,
	apperror.CodeQuestionBankArchived:             http.StatusConflict,
	apperror.CodeQuestionBankNotArchived:          http.StatusConflict,
	apperror.CodeQuestionBankDuplicateActive:      http.StatusConflict,
	apperror.CodeQuestionBankSimilarFound:         http.StatusConflict,
	apperror.CodeQuestionBankCapacityReached:      http.StatusConflict,
	apperror.CodeQuestionBankLimitReached:         http.StatusConflict,
	apperror.CodeEntitlementLimitReached:          http.StatusConflict,
	apperror.CodeQuestionBankLabelExists:          http.StatusConflict,
	apperror.CodeLimitRequestOpen:                 http.StatusConflict,
	apperror.CodeLimitRequestDecided:              http.StatusConflict,
	apperror.CodeLimitRequestNotFound:             http.StatusNotFound,
	apperror.CodeQuestionBankFieldInvalid:         http.StatusUnprocessableEntity,
	apperror.CodeQuestionBankFilterInvalid:        http.StatusBadRequest,
	apperror.CodeQuestionBankPreviewExpired:       http.StatusGone,
	apperror.CodeQuestionBankRestoreConflict:      http.StatusConflict,
	apperror.CodeRoadmapGenerating:                http.StatusConflict,
	apperror.CodeRoadmapGenerationFailed:          http.StatusBadGateway,
	apperror.CodeInvalidRoadmapGenerationOutput:   http.StatusBadGateway,
	apperror.CodeRoadmapRegenerateNotAllowed:      http.StatusConflict,
	apperror.CodeRoadmapNotRetryable:              http.StatusConflict,
	apperror.CodeRoadmapNotReady:                  http.StatusConflict,
	apperror.CodeInterviewStartIntentConflict:     http.StatusConflict,
	apperror.CodeSetupNotReady:                    http.StatusConflict,
	apperror.CodeJobPostingNotPending:             http.StatusConflict,
	apperror.CodeJobPostingChanged:                http.StatusConflict,
	apperror.CodeJobPostingLimitReached:           http.StatusConflict,
	apperror.CodeGuidelineVersionConflict:         http.StatusConflict,
	apperror.CodeBusinessSettingsVersionConflict:  http.StatusConflict,
	apperror.CodeQuestionBankNotReady:             http.StatusConflict,
	apperror.CodeQuestionBankCoverageInsufficient: http.StatusConflict,
	apperror.CodeGradingConfigIncomplete:          http.StatusConflict,
	apperror.CodeMetricCoverageIncomplete:         http.StatusConflict,
	apperror.CodeJobPostingRequirementsLocked:     http.StatusConflict,
	apperror.CodeJobPostingNotEditable:            http.StatusConflict,
	apperror.CodeJobPostingTextLocked:             http.StatusConflict,
	apperror.CodeJobPostingNotRejected:            http.StatusConflict,
	apperror.CodeJobPostingPolicyNotAccepted:      http.StatusConflict,
	apperror.CodeEvaluationMetricUnknown:          http.StatusBadRequest,
	apperror.CodeEvaluationMetricDuplicate:        http.StatusBadRequest,
	apperror.CodeEvaluationWeightInvalid:          http.StatusBadRequest,
	apperror.CodeEvaluationWeightTotalMismatch:    http.StatusBadRequest,
	apperror.CodeEvaluationWeightsLocked:          http.StatusConflict,
	apperror.CodeRubricNotFound:                   http.StatusNotFound,
	apperror.CodeRubricLocked:                     http.StatusConflict,
	apperror.CodeRubricInUse:                      http.StatusConflict,
	apperror.CodeQuestionStale:                    http.StatusConflict,
	apperror.CodeExpectedAnswerReviewRequired:     http.StatusConflict,
	apperror.CodeRubricStale:                      http.StatusConflict,
	apperror.CodeRoadmapItemNotFound:              http.StatusNotFound,
	apperror.CodeApplicationNotFound:              http.StatusNotFound,
	apperror.CodeMarketplaceEditRequired:          http.StatusConflict,
	apperror.CodeInterviewInProgress:              http.StatusConflict,
	apperror.CodeApplicationNotPending:            http.StatusConflict,
	apperror.CodeApplicationNotEligible:           http.StatusConflict,
	apperror.CodeIntakeNotOpen:                    http.StatusConflict,
	apperror.CodeInterviewCapacityNotFunded:       http.StatusConflict,
	apperror.CodeInterviewCapacityFull:            http.StatusConflict,
	apperror.CodeInterviewCapacityAlreadyFunded:   http.StatusConflict,
	apperror.CodeAlreadyApplied:                   http.StatusConflict,
	apperror.CodeInterviewNotFound:                http.StatusNotFound,
	apperror.CodeRoleProfileRequired:              http.StatusConflict,
	apperror.CodeInterviewCompleted:               http.StatusConflict,
	apperror.CodeInterviewTurnConflict:            http.StatusConflict,
	apperror.CodeInterviewNotCompleted:            http.StatusConflict,
	apperror.CodeEvaluationAttemptsExceeded:       http.StatusConflict,
	apperror.CodeRateLimited:                      http.StatusTooManyRequests,
	apperror.CodeLLMBudgetExceeded:                http.StatusTooManyRequests,
	apperror.CodeAIServiceBusy:                    http.StatusServiceUnavailable,
	apperror.CodeFinalReviewLocked:                http.StatusConflict,
	apperror.CodeApplicationNotInterviewed:        http.StatusConflict,
	apperror.CodeRecordingNotFound:                http.StatusNotFound,
	apperror.CodeVideoAnalysisUnavailable:         http.StatusServiceUnavailable,
	apperror.CodeVideoAnalysisNoRecording:         http.StatusConflict,
	apperror.CodeVideoAnalysisAttempts:            http.StatusConflict,
	apperror.CodeRecordingNotAllowed:              http.StatusConflict,
	apperror.CodeRecordingUploadLimit:             http.StatusConflict,
	apperror.CodeRecordingIntegrity:               http.StatusConflict,
	apperror.CodeRecordingConsentRequired:         http.StatusConflict,
	apperror.CodeKnowledgeDocumentNotFound:        http.StatusNotFound,
	apperror.CodeKnowledgeLimitReached:            http.StatusConflict,
	apperror.CodeKnowledgeFileTooLarge:            http.StatusRequestEntityTooLarge,
	apperror.CodeKnowledgeUnsupportedType:         http.StatusUnsupportedMediaType,
	apperror.CodeKnowledgeInvalidState:            http.StatusConflict,
	apperror.CodeAccountHasActiveWork:             http.StatusConflict,
	apperror.CodeAdminCannotSelfDelete:            http.StatusForbidden,
	apperror.CodeReauthRequired:                   http.StatusForbidden,
	apperror.CodeReauthFailed:                     http.StatusForbidden,
	apperror.CodeAccountHasPendingPayment:         http.StatusConflict,
	apperror.CodeWalletForfeitUnconfirmed:         http.StatusConflict,
	apperror.CodeInvalidCredentials:               http.StatusUnauthorized,
	apperror.CodeAccountNotFound:                  http.StatusNotFound,
	apperror.CodeAccountLocked:                    http.StatusForbidden,
	apperror.CodeInvalidToken:                     http.StatusUnauthorized,
	apperror.CodeAuthUnavailable:                  http.StatusServiceUnavailable,
	apperror.CodeForbidden:                        http.StatusForbidden,
	apperror.CodeAdminMFARequired:                 http.StatusForbidden,
	apperror.CodeOnboardingRoleConflict:           http.StatusConflict,
	apperror.CodeJobPostingInterviewDuration:      http.StatusBadRequest,
	apperror.CodeJobPostingEarlyStopRun:           http.StatusBadRequest,
	apperror.CodeJobPostingSalaryLimit:            http.StatusBadRequest,
	apperror.CodeJobPostingSalaryInvalid:          http.StatusBadRequest,
	apperror.CodeJobPostingSalaryOrder:            http.StatusBadRequest,
	apperror.CodeJobPostingInputInvalid:           http.StatusBadRequest,
	apperror.CodeValidation:                       http.StatusBadRequest,
	apperror.CodeInvalidProfilePhoto:              http.StatusBadRequest,
	apperror.CodeProfilePhotoUploadUnavailable:    http.StatusBadRequest,
	apperror.CodeInternal:                         http.StatusInternalServerError,

	// Wallet / payment domain.
	apperror.CodeWalletNotFound:          http.StatusNotFound,
	apperror.CodeInsufficientBalance:     http.StatusUnprocessableEntity,
	apperror.CodePackageNotFound:         http.StatusNotFound,
	apperror.CodeCoinPackageNotFound:     http.StatusNotFound,
	apperror.CodeTransactionNotFound:     http.StatusNotFound,
	apperror.CodePaymentGatewayError:     http.StatusBadGateway,
	apperror.CodePayOSError:              http.StatusBadGateway,
	apperror.CodeWebhookSignatureInvalid: http.StatusBadRequest,

	// Coin transfer between users (KAN-369).
	apperror.CodeCoinTransferKeyInvalid:    http.StatusBadRequest,
	apperror.CodeCoinTransferKeyConflict:   http.StatusConflict,
	apperror.CodeCoinRecipientBalanceLimit: http.StatusConflict,
}

func OK(c *gin.Context, data interface{}) {
	c.JSON(http.StatusOK, Envelope{Success: true, Data: data})
}

func Created(c *gin.Context, data interface{}) {
	c.JSON(http.StatusCreated, Envelope{Success: true, Data: data})
}

// ErrorCodeKey is the gin context key under which Error records the response error code, for the
// access log.
const ErrorCodeKey = "response_error_code"

// Error writes the client-safe error envelope and logs the root cause, which the envelope hides.
// Client errors (4xx) log at warn and server errors (5xx) at error, both with the request ID,
// the application error code and the sanitized cause chain.
func Error(c *gin.Context, err error) {
	status, body := failure(c, err)
	c.JSON(status, body)
}

// Failure logs the error and returns its client-safe response without writing it.
func Failure(c *gin.Context, err error) (int, Envelope) {
	return failure(c, err)
}

func failure(c *gin.Context, err error) (int, Envelope) {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) && appErr != nil {
		status, known := httpStatusByCode[appErr.Code]
		if !known {
			status = http.StatusInternalServerError
		}
		logFailure(c, status, string(appErr.Code), err)
		return status, Envelope{
			Success: false,
			Error:   &ErrorBody{Code: appErr.Code, Message: appErr.Message, Details: appErr.Details},
		}
	}

	logFailure(c, http.StatusInternalServerError, string(apperror.CodeInternal), err)
	return http.StatusInternalServerError, Envelope{
		Success: false,
		Error:   &ErrorBody{Code: apperror.CodeInternal, Message: "something wrong happen"},
	}
}

func logFailure(c *gin.Context, status int, code string, err error) {
	c.Set(ErrorCodeKey, code)
	ctx := context.Background()
	if c.Request != nil {
		ctx = c.Request.Context()
	}
	// Skip logFailure, failure and its public entry point to reach the handler.
	log := logger.FromContext(ctx).WithOptions(zap.AddCallerSkip(3))
	fields := []zap.Field{
		logger.Code(code),
		zap.Int("status", status),
		zap.String("route", c.FullPath()),
		logger.Cause(err),
	}
	if c.Request != nil {
		fields = append(fields, zap.String("method", c.Request.Method))
	}
	if status >= http.StatusInternalServerError {
		log.Error("request failed", fields...)
		return
	}
	log.Warn("request rejected", fields...)
}
