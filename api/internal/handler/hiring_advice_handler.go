package handler

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/hiringadvice/domain"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// HiringAdviceService is the AI hiring advice use case of an interviewed Application.
type HiringAdviceService interface {
	Get(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) (domain.State, error)
	Generate(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) (domain.Advice, error)
}

type HiringAdviceHandler struct{ service HiringAdviceService }

func NewHiringAdviceHandler(service HiringAdviceService) *HiringAdviceHandler {
	return &HiringAdviceHandler{service: service}
}

// Get godoc
// @Summary Read the AI hiring advice of an Application
// @Description Recruiter only, own postings. Says whether the AI advice feature is on (available) and returns the advice already stored for the Application, or null when the Recruiter has not asked for it yet. Reading never calls a model and never costs AI usage. The advice stays readable after the final decision. Errors: VALIDATION_ERROR (bad IDs), FORBIDDEN (not a Recruiter), APPLICATION_NOT_FOUND (missing, not on this posting, or the posting is not yours).
// @Tags applications
// @Produce json
// @Security SessionCookie
// @Param id path string true "Job Posting ID" format(uuid)
// @Param applicationId path string true "Application ID" format(uuid)
// @Success 200 {object} response.Envelope{data=domain.State}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /job-postings/{id}/applications/{applicationId}/ai-advice [get]
func (h *HiringAdviceHandler) Get(c *gin.Context) {
	userID, role, postingID, applicationID, ok := applicationTarget(c)
	if !ok {
		return
	}
	state, err := h.service.Get(c.Request.Context(), userID, role, postingID, applicationID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, state)
}

// Generate godoc
// @Summary Ask the AI for a hiring recommendation
// @Description Recruiter only, own postings, and only when the Recruiter asks: nothing runs on its own. The Application must be interviewed and not yet decided, and its interview must have a completed evaluation with an overall score. A decision model (Clef) says hire or not from the scores and the evaluator's feedback, and a chat model writes the reasons; when the chat model fails the reasons are read from the scores (explanation_source scores) and the verdict stands. The advice is stored: asking again returns it without calling a model or spending AI usage. It is advice only and never changes the Application. It spends one unit of the daily AI usage, given back when no advice results. Errors: VALIDATION_ERROR (bad IDs), FORBIDDEN (not a Recruiter), APPLICATION_NOT_FOUND (missing, not on this posting, or the posting is not yours), APPLICATION_NOT_INTERVIEWED (not interviewed yet, or already decided), INTERVIEW_NOT_COMPLETED (no completed evaluation with an overall score yet), LLM_BUDGET_EXCEEDED (daily AI usage spent), AI_SERVICE_BUSY (the feature is off, or the decision model failed; try again later).
// @Tags applications
// @Produce json
// @Security SessionCookie
// @Param id path string true "Job Posting ID" format(uuid)
// @Param applicationId path string true "Application ID" format(uuid)
// @Success 200 {object} response.Envelope{data=domain.Advice}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 429 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id}/applications/{applicationId}/ai-advice [post]
func (h *HiringAdviceHandler) Generate(c *gin.Context) {
	userID, role, postingID, applicationID, ok := applicationTarget(c)
	if !ok {
		return
	}
	advice, err := h.service.Generate(c.Request.Context(), userID, role, postingID, applicationID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, advice)
}
