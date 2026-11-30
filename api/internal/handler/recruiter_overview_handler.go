package handler

import (
	"context"

	overviewdomain "github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type RecruiterOverviewService interface {
	Get(ctx context.Context, recruiterID uuid.UUID, role string, days int) (overviewdomain.RecruiterOverview, error)
}

type RecruiterOverviewHandler struct{ service RecruiterOverviewService }

func NewRecruiterOverviewHandler(service RecruiterOverviewService) *RecruiterOverviewHandler {
	return &RecruiterOverviewHandler{service: service}
}

// Get godoc
// @Summary Get the Recruiter overview
// @Description Recruiter only. Read-only aggregates over the caller's own Job Postings for a window of 7, 30 or 90 days (default 30). The window is [now-days, now) and previous_window is the immediately preceding window of equal length, so every windowed figure has a same-length comparison. applications by status are all-time counts; received_* count applications created in a window. interviews are recruitment interviews: completed_* use completed_at and average_score covers only interviews that have a score (null when none). activity pairs applications received and interviews completed at the same offset of each window, in 24-hour buckets for 7 or 30 days and 7-day buckets for 90 days. top_postings ranks up to 5 of the caller's postings by applications received in the window. The response carries no candidate names, CV content or answers.
// @Tags recruiter-overview
// @Produce json
// @Security SessionCookie
// @Param days query int false "Window in days" Enums(7, 30, 90) default(30)
// @Success 200 {object} response.Envelope{data=domain.RecruiterOverview}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /recruiter/overview [get]
func (h *RecruiterOverviewHandler) Get(c *gin.Context) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	days, ok := adminOverviewDays(c)
	if !ok {
		return
	}
	result, err := h.service.Get(c.Request.Context(), user.ID, user.Role, days)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}
