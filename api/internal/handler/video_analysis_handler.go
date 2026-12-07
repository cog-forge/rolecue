package handler

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/videoanalysis/domain"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// VideoAnalysisService is the AI video analysis use case of a recruitment recording.
type VideoAnalysisService interface {
	Get(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) (domain.AnalysisState, error)
	Request(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) (domain.Analysis, error)
}

type VideoAnalysisHandler struct{ service VideoAnalysisService }

func NewVideoAnalysisHandler(service VideoAnalysisService) *VideoAnalysisHandler {
	return &VideoAnalysisHandler{service: service}
}

// Get godoc
// @Summary Read the AI video analysis of an Application's recording
// @Description Recruiter only, own postings. Says whether the feature is on (available) and returns the analysis already asked for, or null when the Recruiter has not asked. While the analysis is queued or running, status says so and the client polls this route. A succeeded analysis holds a summary and the observed events, with times in milliseconds from the start of the recording (null when unknown). The events are observations for the Recruiter to review, never a verdict. Reading a succeeded analysis is written to the access audit as video_analysis_view. The Candidate never sees it.
// @Tags applications
// @Produce json
// @Security SessionCookie
// @Param id path string true "Job Posting ID" format(uuid)
// @Param applicationId path string true "Application ID" format(uuid)
// @Success 200 {object} response.Envelope{data=domain.AnalysisState}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /job-postings/{id}/applications/{applicationId}/video-analysis [get]
func (h *VideoAnalysisHandler) Get(c *gin.Context) {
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

// Request godoc
// @Summary Ask for the AI analysis of an Application's recording
// @Description Recruiter only, own postings, and only when the Recruiter asks: nothing runs on its own. The interview must be completed with a ready recording (VIDEO_ANALYSIS_NO_RECORDING otherwise). It queues the analysis and answers at once; the recording is analysed in the background, which takes about half the length of the interview, and the client polls GET. Asking again returns the analysis that exists; only a failed analysis is started again, up to 3 attempts in all (VIDEO_ANALYSIS_ATTEMPTS_EXCEEDED). VIDEO_ANALYSIS_UNAVAILABLE when the feature is not configured. Trusted Origin required.
// @Tags applications
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job Posting ID" format(uuid)
// @Param applicationId path string true "Application ID" format(uuid)
// @Success 200 {object} response.Envelope{data=domain.Analysis}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 429 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id}/applications/{applicationId}/video-analysis [post]
func (h *VideoAnalysisHandler) Request(c *gin.Context) {
	userID, role, postingID, applicationID, ok := applicationTarget(c)
	if !ok {
		return
	}
	analysis, err := h.service.Request(c.Request.Context(), userID, role, postingID, applicationID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, analysis)
}
