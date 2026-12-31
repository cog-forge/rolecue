package handler

import (
	"context"
	"net/http"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type applicationEvaluationRetrier interface {
	RetryEvaluation(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) error
}

// RetryEvaluation godoc
// @Summary Grade a failed interview evaluation again
// @Description Recruiter only, own postings. Queues the failed evaluation of an Application's interview again; the System Handler grades it shortly after. Errors: VALIDATION_ERROR, FORBIDDEN (not a Recruiter), EVALUATION_NOT_RETRYABLE (nothing failed, or the posting is not yours).
// @Tags applications
// @Produce json
// @Security SessionCookie
// @Param id path string true "Job Posting ID" format(uuid)
// @Param applicationId path string true "Application ID" format(uuid)
// @Success 204
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /job-postings/{id}/applications/{applicationId}/evaluation/retry [post]
func (h *ApplicationHandler) RetryEvaluation(c *gin.Context) {
	userID, role, postingID, applicationID, ok := applicationTarget(c)
	if !ok {
		return
	}
	service, ok := h.service.(applicationEvaluationRetrier)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInternal, "evaluation retry is not configured"))
		return
	}
	if err := service.RetryEvaluation(c.Request.Context(), userID, role, postingID, applicationID); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}
