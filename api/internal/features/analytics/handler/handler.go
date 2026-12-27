package handler

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/analytics/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Service is the analytics service contract used by HTTP handlers.
type Service interface {
	GetCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID) (*domain.CandidateGoal, error)
	UpsertCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID, in domain.UpsertCandidateGoalInput) (domain.CandidateGoal, error)
	DeleteCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID) error
	CandidateRoleInsights(ctx context.Context, roleProfileID, candidateID uuid.UUID) (domain.CandidateRoleInsights, error)
	CandidateOverviewInsights(ctx context.Context, candidateID uuid.UUID) (domain.CandidateOverviewInsights, error)
	InterviewDelta(ctx context.Context, interviewID, candidateID uuid.UUID) (domain.InterviewDelta, error)

	GetRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID) (*domain.RecruiterGoal, error)
	UpsertRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID, in domain.UpsertRecruiterGoalInput) (domain.RecruiterGoal, error)
	DeleteRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID) error
	JobPostingIntelligence(ctx context.Context, postingID, recruiterID uuid.UUID) (domain.JobPostingIntelligence, error)

	AccountUsage(ctx context.Context, userID uuid.UUID, role string, windowDays int, period *domain.UsageWindow) (domain.AccountUsage, error)
	AdminAccountUsage(ctx context.Context, targetUserID uuid.UUID, windowDays int) (domain.AdminAccountUsage, error)

	ReusableBankAnalytics(ctx context.Context, recruiterID uuid.UUID) (domain.ReusableBankAnalytics, error)
	AdminUnitEconomics(ctx context.Context, windowDays int) (domain.AdminUnitEconomics, error)
	AdminAnomalies(ctx context.Context) (domain.AdminAnomalyFeed, error)
	AdminVoiceHealth(ctx context.Context, windowDays int) (domain.AdminVoiceHealth, error)

	JobPostingPreFlight(ctx context.Context, postingID, recruiterID uuid.UUID) (domain.PreFlightReadiness, error)
	ApplicationVideoTimeline(ctx context.Context, postingID, applicationID, recruiterID uuid.UUID) (domain.VideoQuestionTimeline, error)
}

type Handler struct {
	service Service
}

func NewHandler(service Service) *Handler {
	return &Handler{service: service}
}

// --- Candidate Goals & Insights ---

func (h *Handler) GetCandidateGoal(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	profileID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid role profile id"))
		return
	}
	goal, err := h.service.GetCandidateGoal(c.Request.Context(), profileID, userID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, goal)
}

func (h *Handler) PutCandidateGoal(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	profileID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid role profile id"))
		return
	}
	var body domain.UpsertCandidateGoalInput
	if err := decodeStrictJSON(c, &body); err != nil {
		response.Error(c, err)
		return
	}
	goal, err := h.service.UpsertCandidateGoal(c.Request.Context(), profileID, userID, body)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, goal)
}

func (h *Handler) DeleteCandidateGoal(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	profileID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid role profile id"))
		return
	}
	if err := h.service.DeleteCandidateGoal(c.Request.Context(), profileID, userID); err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) CandidateRoleInsights(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	profileID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid role profile id"))
		return
	}
	data, err := h.service.CandidateRoleInsights(c.Request.Context(), profileID, userID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

func (h *Handler) CandidateOverviewInsights(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	data, err := h.service.CandidateOverviewInsights(c.Request.Context(), userID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

func (h *Handler) InterviewDelta(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	interviewID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid interview id"))
		return
	}
	data, err := h.service.InterviewDelta(c.Request.Context(), interviewID, userID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

// --- Recruiter Goals & Hiring Intelligence ---

func (h *Handler) GetRecruiterGoal(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	postingID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid job posting id"))
		return
	}
	goal, err := h.service.GetRecruiterGoal(c.Request.Context(), postingID, userID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, goal)
}

func (h *Handler) PutRecruiterGoal(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	postingID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid job posting id"))
		return
	}
	var body domain.UpsertRecruiterGoalInput
	if err := decodeStrictJSON(c, &body); err != nil {
		response.Error(c, err)
		return
	}
	goal, err := h.service.UpsertRecruiterGoal(c.Request.Context(), postingID, userID, body)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, goal)
}

func (h *Handler) DeleteRecruiterGoal(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	postingID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid job posting id"))
		return
	}
	if err := h.service.DeleteRecruiterGoal(c.Request.Context(), postingID, userID); err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) JobPostingIntelligence(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	postingID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid job posting id"))
		return
	}
	data, err := h.service.JobPostingIntelligence(c.Request.Context(), postingID, userID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

// --- Per-Account Usage ---

// AccountUsage answers for the last ?window= days, or for ?from= (inclusive) to ?to= (exclusive), both RFC3339.
func (h *Handler) AccountUsage(c *gin.Context) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	windowDays := parseWindowDays(c.Query("window"))
	period, err := parseUsagePeriod(c)
	if err != nil {
		response.Error(c, err)
		return
	}
	data, err := h.service.AccountUsage(c.Request.Context(), user.ID, user.Role, windowDays, period)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

func (h *Handler) AdminAccountUsage(c *gin.Context) {
	targetID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid user id"))
		return
	}
	windowDays := parseWindowDays(c.Query("window"))
	data, err := h.service.AdminAccountUsage(c.Request.Context(), targetID, windowDays)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

// --- Phase 2B: Reusable Bank Calibration & Admin Intelligence ---

func (h *Handler) ReusableBankAnalytics(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	data, err := h.service.ReusableBankAnalytics(c.Request.Context(), userID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

func (h *Handler) AdminUnitEconomics(c *gin.Context) {
	windowDays := parseWindowDays(c.Query("window"))
	data, err := h.service.AdminUnitEconomics(c.Request.Context(), windowDays)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

func (h *Handler) AdminAnomalies(c *gin.Context) {
	data, err := h.service.AdminAnomalies(c.Request.Context())
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

func (h *Handler) AdminVoiceHealth(c *gin.Context) {
	windowDays := parseWindowDays(c.Query("window"))
	data, err := h.service.AdminVoiceHealth(c.Request.Context(), windowDays)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

func (h *Handler) JobPostingPreFlight(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	postingID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid job posting id"))
		return
	}
	data, err := h.service.JobPostingPreFlight(c.Request.Context(), postingID, userID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

func (h *Handler) ApplicationVideoTimeline(c *gin.Context) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	postingID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid job posting id"))
		return
	}
	applicationID, err := uuid.Parse(c.Param("applicationId"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid application id"))
		return
	}
	data, err := h.service.ApplicationVideoTimeline(c.Request.Context(), postingID, applicationID, userID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

// parseUsagePeriod reads from and to. They come together; nil means neither was sent.
func parseUsagePeriod(c *gin.Context) (*domain.UsageWindow, error) {
	from, to := c.Query("from"), c.Query("to")
	if from == "" && to == "" {
		return nil, nil
	}
	start, err := time.Parse(time.RFC3339, from)
	if err != nil {
		return nil, apperror.New(apperror.CodeValidation, "invalid from")
	}
	end, err := time.Parse(time.RFC3339, to)
	if err != nil {
		return nil, apperror.New(apperror.CodeValidation, "invalid to")
	}
	return &domain.UsageWindow{From: start, To: end}, nil
}

func parseWindowDays(raw string) int {
	raw = strings.TrimSpace(strings.ToLower(raw))
	raw = strings.TrimSuffix(raw, "d")
	if raw == "" {
		return 30
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n <= 0 {
		return 30
	}
	return n
}

func decodeStrictJSON(c *gin.Context, dst any) error {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
	dec := json.NewDecoder(c.Request.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return apperror.New(apperror.CodeValidation, "invalid request body")
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return apperror.New(apperror.CodeValidation, "invalid request body")
	}
	return nil
}
