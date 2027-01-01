package handler

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type ModerationService interface {
	List(ctx context.Context, role string, filter domain.ListFilter) ([]domain.PostingSummary, int64, error)
	Get(ctx context.Context, role string, id uuid.UUID) (domain.ReviewPosting, error)
	ReviewWithAI(ctx context.Context, adminID uuid.UUID, role string, id uuid.UUID, language string) (domain.AIReviewSummary, error)
	CommentQuestion(ctx context.Context, adminID uuid.UUID, role string, postingID, questionID uuid.UUID, comment string) (domain.QuestionCommentResult, error)
	Approve(ctx context.Context, adminID uuid.UUID, role string, id uuid.UUID, submission int32) (domain.ReviewPosting, error)
	Reject(ctx context.Context, adminID uuid.UUID, role string, id uuid.UUID, submission int32, reason string, ruleIDs []string) (domain.ReviewPosting, error)
}
type ModerationHandler struct{ service ModerationService }

func NewModerationHandler(service ModerationService) *ModerationHandler {
	return &ModerationHandler{service: service}
}

// ApprovePostingRequest is the body of approve: the submission the Admin read.
type ApprovePostingRequest struct {
	SubmissionCount int32 `json:"submission_count" binding:"required"`
}

// RejectPostingRequest is the body of reject. The names match the reject_reason and reject_rule_ids fields
// returned in the posting. The service refuses a missing field like an empty one, naming the field.
type RejectPostingRequest struct {
	// SubmissionCount is the submission_count of the posting the Admin read.
	SubmissionCount int32  `json:"submission_count" binding:"required"`
	RejectReason    string `json:"reject_reason" binding:"required"`
	// RuleIDs are the Job Posting Policy rules the posting breaks, 1 to 14.
	RuleIDs []string `json:"rule_ids" binding:"required" example:"JP-08,JP-09"`
}

type QuestionCommentRequest struct {
	Comment *string `json:"comment"`
}

func moderationUser(c *gin.Context) (uuid.UUID, string, bool) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return uuid.Nil, "", false
	}
	return user.ID, user.Role, true
}

func moderationID(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid job posting ID"))
		return uuid.Nil, false
	}
	return id, true
}

func moderationJSON(c *gin.Context, target any) bool {
	if c.ContentType() != "application/json" {
		response.Error(c, apperror.New(apperror.CodeValidation, "Content-Type must be application/json"))
		return false
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
	decoder := json.NewDecoder(c.Request.Body)
	decoder.DisallowUnknownFields()
	var extra any
	if decoder.Decode(target) != nil || decoder.Decode(&extra) != io.EOF {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid request body"))
		return false
	}
	return true
}

// moderationFilter reads the queue filters. Each parameter may appear at most once; a missing
// status means the pending queue and "all" removes the status filter.
func moderationFilter(c *gin.Context) (domain.ListFilter, bool) {
	pending := domain.PostingStatusPending
	filter := domain.ListFilter{Status: &pending, Limit: 20}
	fail := func(msg string) (domain.ListFilter, bool) {
		response.Error(c, apperror.New(apperror.CodeValidation, msg))
		return domain.ListFilter{}, false
	}
	single := func(name string) (string, bool, bool) {
		raw, exists := c.GetQueryArray(name)
		if !exists {
			return "", false, true
		}
		return raw[0], true, len(raw) == 1
	}
	for _, param := range []struct {
		name     string
		value    *int32
		min, max int64
	}{{"limit", &filter.Limit, 1, 100}, {"offset", &filter.Offset, 0, 2147483647}} {
		raw, exists, once := single(param.name)
		if !exists {
			continue
		}
		value, err := strconv.ParseInt(raw, 10, 32)
		if !once || err != nil || value < param.min || value > param.max {
			return fail("invalid pagination parameters")
		}
		*param.value = int32(value)
	}
	if raw, exists, once := single("status"); exists {
		status := domain.PostingStatus(raw)
		switch {
		case !once:
			return fail("invalid status filter")
		case raw == "all":
			filter.Status = nil
		case status.Valid():
			filter.Status = &status
		default:
			return fail("invalid status filter")
		}
	}
	if raw, exists, once := single("recruiter_id"); exists {
		id, err := uuid.Parse(raw)
		if !once || err != nil {
			return fail("invalid recruiter ID")
		}
		filter.RecruiterID = &id
	}
	for _, param := range []struct {
		name  string
		value **time.Time
	}{{"from", &filter.From}, {"to", &filter.To}} {
		raw, exists, once := single(param.name)
		if !exists {
			continue
		}
		t, err := time.Parse(time.RFC3339, raw)
		if !once || err != nil {
			return fail("invalid " + param.name + " date; use RFC 3339, e.g. 2026-10-01T00:00:00Z")
		}
		*param.value = &t
	}
	return filter, true
}

// moderationLanguage reads the language the AI review is written in, English by default.
func moderationLanguage(c *gin.Context) (string, bool) {
	raw, exists := c.GetQueryArray("language")
	if !exists {
		return "en", true
	}
	if len(raw) != 1 || (raw[0] != "en" && raw[0] != "vi") {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid language; use en or vi"))
		return "", false
	}
	return raw[0], true
}

// List godoc
// @Summary List Job Postings for moderation
// @Description Admin only. Newest first. Without status, returns the pending queue; status=all removes the filter. The date window is [from, to) on created_at.
// @Tags admin-job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param status query string false "pending (default), open, intake_closed, closed, rejected or all"
// @Param recruiter_id query string false "Recruiter user ID" format(uuid)
// @Param from query string false "Created at or after (RFC 3339)" format(date-time)
// @Param to query string false "Created before (RFC 3339)" format(date-time)
// @Param limit query int false "Page size" default(20) minimum(1) maximum(100)
// @Param offset query int false "Number of items to skip" default(0) minimum(0) maximum(2147483647)
// @Success 200 {object} response.Envelope{data=response.Page[domain.PostingSummary]}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /admin/job-postings [get]
func (h *ModerationHandler) List(c *gin.Context) {
	_, role, ok := moderationUser(c)
	if !ok {
		return
	}
	filter, ok := moderationFilter(c)
	if !ok {
		return
	}
	result, total, err := h.service.List(c.Request.Context(), role, filter)
	if err != nil {
		response.Error(c, err)
		return
	}
	if result == nil {
		result = []domain.PostingSummary{}
	}
	response.OK(c, response.Page[domain.PostingSummary]{Items: result, Pagination: response.Pagination{Limit: filter.Limit, Offset: filter.Offset, Total: total}})
}

// Get godoc
// @Summary Get a Job Posting for review
// @Description Admin only. Read-only: the Admin cannot edit posting content, the 3D interviewer or the voice. content_path is the URL of the JD content the Admin reviews; core_question_count and grading_incomplete_count show whether the posting can be approved (it needs at least one), and coverage says whether the bank can cover every active evaluation metric within the interview question limit (passes, covered of total, the missing metrics by name). reject_rule_ids are the Job Posting Policy rules of the active rejection and last_reject_rule_ids those of the latest one, kept after a resubmission. ai_review is the latest AI review of the current submission, or null.
// @Tags admin-job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param id path string true "Job posting ID" format(uuid)
// @Success 200 {object} response.Envelope{data=domain.ReviewPosting}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /admin/job-postings/{id} [get]
func (h *ModerationHandler) Get(c *gin.Context) {
	_, role, ok := moderationUser(c)
	if !ok {
		return
	}
	id, ok := moderationID(c)
	if !ok {
		return
	}
	result, err := h.service.Get(c.Request.Context(), role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// ReviewWithAI godoc
// @Summary Review a Job Posting with AI
// @Description Admin only. Trusted Origin required. Checks the posting against every Job Posting Policy rule and compares its fields with the JD. The result only advises: the recommendation is computed by the backend from the rule results, and the Admin decides. A review of a posting that is waiting for a decision is stored and returned as ai_review by GET /admin/job-postings/{id} until the posting is resubmitted.
// @Tags admin-job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job posting ID" format(uuid)
// @Param language query string false "Language of the summary and the suggestions" Enums(en, vi) default(en)
// @Success 200 {object} response.Envelope{data=domain.AIReviewSummary}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 429 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /admin/job-postings/{id}/ai-review [post]
func (h *ModerationHandler) ReviewWithAI(c *gin.Context) {
	adminID, role, ok := moderationUser(c)
	if !ok {
		return
	}
	id, ok := moderationID(c)
	if !ok {
		return
	}
	language, ok := moderationLanguage(c)
	if !ok {
		return
	}
	// A review may use its whole time budget, which is longer than the server's write timeout. The server sets
	// the deadline anew for the next request on the connection.
	_ = http.NewResponseController(c.Writer).SetWriteDeadline(time.Now().Add(domain.AIReviewTimeout + 15*time.Second))
	result, err := h.service.ReviewWithAI(c.Request.Context(), adminID, role, id, language)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

func (h *ModerationHandler) CommentQuestion(c *gin.Context) {
	adminID, role, ok := moderationUser(c)
	if !ok {
		return
	}
	postingID, ok := moderationID(c)
	if !ok {
		return
	}
	questionID, err := uuid.Parse(c.Param("questionId"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid question ID"))
		return
	}
	var req QuestionCommentRequest
	if !moderationJSON(c, &req) {
		return
	}
	comment := ""
	if req.Comment != nil {
		comment = *req.Comment
	}
	result, err := h.service.CommentQuestion(c.Request.Context(), adminID, role, postingID, questionID, comment)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// Approve godoc
// @Summary Approve a pending Job Posting
// @Description Admin only. Trusted Origin required. Moves pending to open. The posting reaches Candidates on the job board only once its Recruiter funds interview slots. The posting needs at least one core question (409 QUESTION_BANK_NOT_READY otherwise), every question needs an active rubric of the Recruiter and a valid expected answer (409 GRADING_CONFIG_INCOMPLETE; grading_incomplete_count in the review shows how many), and the bank must be able to cover every active evaluation metric within the interview question limit (409 METRIC_COVERAGE_INCOMPLETE; coverage in the review names the missing metrics), so that every Candidate can start an interview, because its question bank is locked once it leaves pending. Approving an already open posting returns it unchanged; any other non-pending state is 409 JOB_POSTING_NOT_PENDING.
// @Tags admin-job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job posting ID" format(uuid)
// @Param request body ApprovePostingRequest true "The submission the Admin read; 409 JOB_POSTING_CHANGED when it is no longer the current one"
// @Success 200 {object} response.Envelope{data=domain.ReviewPosting}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /admin/job-postings/{id}/approve [post]
func (h *ModerationHandler) Approve(c *gin.Context) {
	adminID, role, ok := moderationUser(c)
	if !ok {
		return
	}
	id, ok := moderationID(c)
	if !ok {
		return
	}
	var req ApprovePostingRequest
	if !moderationJSON(c, &req) {
		return
	}
	result, err := h.service.Approve(c.Request.Context(), adminID, role, id, req.SubmissionCount)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// Reject godoc
// @Summary Reject a pending Job Posting
// @Description Admin only. Trusted Origin required. Moves pending to rejected and stores reject_reason (1-1000 characters) and rule_ids, the Job Posting Policy rules the posting breaks, for the Recruiter. Both are required; rule_ids takes 1 to 14 known rules and is stored without duplicates, in policy order. A refused field is named in error.details.fields. Rejecting an already rejected posting returns it unchanged and keeps the first reason and rules; any other non-pending state is 409. Unknown fields reject the whole request.
// @Tags admin-job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job posting ID" format(uuid)
// @Param request body RejectPostingRequest true "Reject reason and policy rules; body limit 16 KiB"
// @Success 200 {object} response.Envelope{data=domain.ReviewPosting}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /admin/job-postings/{id}/reject [post]
func (h *ModerationHandler) Reject(c *gin.Context) {
	adminID, role, ok := moderationUser(c)
	if !ok {
		return
	}
	id, ok := moderationID(c)
	if !ok {
		return
	}
	var req RejectPostingRequest
	if !moderationJSON(c, &req) {
		return
	}
	result, err := h.service.Reject(c.Request.Context(), adminID, role, id, req.SubmissionCount, req.RejectReason, req.RuleIDs)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}
