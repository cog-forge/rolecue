package handler

import (
	"context"
	"time"

	overviewdomain "github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type RecruiterOverviewService interface {
	Get(ctx context.Context, recruiterID uuid.UUID, role string, days int) (overviewdomain.RecruiterOverview, error)
	GetRange(ctx context.Context, recruiterID uuid.UUID, role string, from, to time.Time) (overviewdomain.RecruiterOverview, error)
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
// @Param from query string false "Start of a custom range (RFC 3339). Send with to; replaces days" format(date-time)
// @Param to query string false "End of a custom range (RFC 3339), clamped to now. Send with from; replaces days" format(date-time)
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
	if from, to, custom, ok := overviewRange(c); !ok {
		return
	} else if custom {
		result, err := h.service.GetRange(c.Request.Context(), user.ID, user.Role, from, to)
		if err != nil {
			response.Error(c, err)
			return
		}
		response.OK(c, result)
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

// overviewRange reads the optional custom range: from and to together, each once, as RFC 3339 times, and not
// together with days. A partial or malformed range is a validation error.
func overviewRange(c *gin.Context) (from, to time.Time, custom, ok bool) {
	rawFrom, hasFrom := c.GetQueryArray("from")
	rawTo, hasTo := c.GetQueryArray("to")
	if !hasFrom && !hasTo {
		return from, to, false, true
	}
	fail := func() (time.Time, time.Time, bool, bool) {
		response.Error(c, apperror.New(apperror.CodeValidation, "from and to must both be given once as RFC 3339 times, without days"))
		return time.Time{}, time.Time{}, false, false
	}
	if _, hasDays := c.GetQueryArray("days"); hasDays || len(rawFrom) != 1 || len(rawTo) != 1 {
		return fail()
	}
	from, errFrom := time.Parse(time.RFC3339, rawFrom[0])
	to, errTo := time.Parse(time.RFC3339, rawTo[0])
	if errFrom != nil || errTo != nil {
		return fail()
	}
	return from, to, true, true
}
