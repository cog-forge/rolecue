package handler

import (
	"context"
	"strconv"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// InterviewHistoryService is the Candidate's session history use case. The interview service implements it.
type InterviewHistoryService interface {
	ListHistory(ctx context.Context, candidateID uuid.UUID, role string, filter domain.HistoryFilter) (domain.HistoryPage, error)
	ListPracticeRoles(ctx context.Context, candidateID uuid.UUID, role string, filter domain.HistoryFilter) (domain.PracticeRolePage, error)
}

type InterviewHistoryHandler struct{ service InterviewHistoryService }

func NewInterviewHistoryHandler(service InterviewHistoryService) *InterviewHistoryHandler {
	return &InterviewHistoryHandler{service: service}
}

// interviewHistoryQueryValue returns the one value of a query parameter. ok is false when the parameter
// appears more than once.
func interviewHistoryQueryValue(c *gin.Context, name string) (value string, present bool, ok bool) {
	raw, exists := c.GetQueryArray(name)
	if !exists {
		return "", false, true
	}
	return raw[0], true, len(raw) == 1
}

// interviewHistoryFilter reads the type and role filters, the start range and the pagination. Each parameter may appear at most once;
// malformed values are validation errors. Ranges are checked by the service.
func interviewHistoryFilter(c *gin.Context) (domain.HistoryFilter, bool) {
	filter := domain.HistoryFilter{Page: 1, PageSize: domain.DefaultHistoryPageSize}
	fail := func(message string) (domain.HistoryFilter, bool) {
		response.Error(c, apperror.New(apperror.CodeValidation, message))
		return domain.HistoryFilter{}, false
	}
	if raw, present, once := interviewHistoryQueryValue(c, "type"); present {
		if !once {
			return fail("invalid interview type filter")
		}
		filter.Type = domain.Type(raw)
	}
	if raw, present, once := interviewHistoryQueryValue(c, "role_profile_id"); present {
		id, err := uuid.Parse(raw)
		if !once || err != nil {
			return fail("invalid role_profile_id")
		}
		filter.RoleProfileID = &id
	}
	for _, param := range []struct {
		name  string
		value **time.Time
	}{{"started_from", &filter.StartedFrom}, {"started_to", &filter.StartedTo}} {
		raw, present, once := interviewHistoryQueryValue(c, param.name)
		if !present {
			continue
		}
		value, err := time.Parse(time.RFC3339, raw)
		if !once || err != nil {
			return fail("invalid " + param.name)
		}
		*param.value = &value
	}
	for _, param := range []struct {
		name  string
		value *int32
	}{{"page", &filter.Page}, {"page_size", &filter.PageSize}} {
		raw, present, once := interviewHistoryQueryValue(c, param.name)
		if !present {
			continue
		}
		value, err := strconv.ParseInt(raw, 10, 32)
		if !once || err != nil {
			return fail("invalid pagination parameters")
		}
		*param.value = int32(value)
	}
	return filter, true
}

// List godoc
// @Summary List the Candidate's interview sessions
// @Description Candidate only. Returns one page of your own sessions, newest first (started_at, then id). status is in_progress until the session is completed, then its evaluation state. Recruitment rows link to the Application through application_id. Never returns questions, answers, feedback text or recording data. Page size is capped at 100.
// @Tags interviews
// @Produce json
// @Security SessionCookie
// @Param type query string false "practice or recruitment"
// @Param role_profile_id query string false "Only practice sessions of this Role Profile" format(uuid)
// @Param started_from query string false "Only sessions started at or after this time (RFC3339)"
// @Param started_to query string false "Only sessions started before this time (RFC3339)"
// @Param page query int false "Page number" default(1) minimum(1)
// @Param page_size query int false "Page size" default(20) minimum(1) maximum(100)
// @Success 200 {object} response.Envelope{data=domain.HistoryPage}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /interviews [get]
func (h *InterviewHistoryHandler) List(c *gin.Context) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	filter, ok := interviewHistoryFilter(c)
	if !ok {
		return
	}
	result, err := h.service.ListHistory(c.Request.Context(), user.ID, user.Role, filter)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// PracticeRoles godoc
// @Summary List the roles the Candidate practised
// @Description Candidate only. Groups your own practice sessions by Role Profile, the most recently practised first, with the number of sessions, the best score and the score of the newest session (null when it has none). The start range also bounds the counts and the scores. total counts the roles, session_total their sessions. Read the sessions of one role with GET /interviews?type=practice&role_profile_id=. Page size is capped at 100.
// @Tags interviews
// @Produce json
// @Security SessionCookie
// @Param started_from query string false "Only sessions started at or after this time (RFC3339)"
// @Param started_to query string false "Only sessions started before this time (RFC3339)"
// @Param page query int false "Page number" default(1) minimum(1)
// @Param page_size query int false "Page size" default(20) minimum(1) maximum(100)
// @Success 200 {object} response.Envelope{data=domain.PracticeRolePage}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /interviews/practice-roles [get]
func (h *InterviewHistoryHandler) PracticeRoles(c *gin.Context) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	filter, ok := interviewHistoryFilter(c)
	if !ok {
		return
	}
	result, err := h.service.ListPracticeRoles(c.Request.Context(), user.ID, user.Role, filter)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}
