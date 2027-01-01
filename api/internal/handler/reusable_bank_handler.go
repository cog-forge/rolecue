package handler

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const (
	reusableBankSmallBodyLimit   = 16 << 10
	reusableBankPreviewBodyLimit = 64 << 10
	reusableBankConfirmBodyLimit = 256 << 10
)

// ReusableBankService defines the business operations exposed by ReusableBankHandler.
type ReusableBankService interface {
	List(ctx context.Context, ownerID uuid.UUID, role string, query domain.ListQuery) (domain.ListResult, error)
	ListTags(ctx context.Context, ownerID uuid.UUID, role string) ([]string, error)
	ListTopics(ctx context.Context, ownerID uuid.UUID, role string) ([]domain.Topic, error)
	CreateCustomSubtopic(ctx context.Context, ownerID uuid.UUID, role string, parentID *uuid.UUID, name string) (domain.Topic, error)
	RenameCustomTopic(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID, name string) (domain.Topic, error)
	DeleteCustomTopic(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID) error
	AdminListTopics(ctx context.Context, role string) ([]domain.Topic, error)
	AdminCreateTopic(ctx context.Context, role string, parentID *uuid.UUID, name string) (domain.Topic, error)
	AdminUpdateTopic(ctx context.Context, role string, id uuid.UUID, name string) (domain.Topic, error)
	AdminDeleteTopic(ctx context.Context, role string, id uuid.UUID) error
	ListFrameworks(ctx context.Context, ownerID uuid.UUID, role string) ([]domain.ClassificationFramework, error)
	AdminListFrameworks(ctx context.Context, role string) ([]domain.ClassificationFramework, error)
	AdminCreateFramework(ctx context.Context, role string, in domain.UpsertFrameworkInput) (domain.ClassificationFramework, error)
	AdminUpdateFramework(ctx context.Context, role string, id uuid.UUID, in domain.UpsertFrameworkInput) (domain.ClassificationFramework, error)
	AdminSetDefaultFramework(ctx context.Context, role string, id uuid.UUID) error
	AdminDeleteFramework(ctx context.Context, role string, id uuid.UUID) error
	Create(ctx context.Context, ownerID uuid.UUID, role string, in domain.CreateInput) (domain.Question, error)
	Update(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID, patch domain.UpdatePatch) (domain.Question, error)
	Delete(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID) error
	BulkSavePreview(ctx context.Context, ownerID uuid.UUID, role string, in domain.BulkSavePreviewInput) (domain.BulkSavePreviewResult, error)
	BulkClassify(ctx context.Context, ownerID uuid.UUID, role string, in domain.BulkClassifyInput) (domain.BulkClassifyResult, error)
	BulkSaveConfirm(ctx context.Context, ownerID uuid.UUID, role string, in domain.BulkSaveConfirmInput) (domain.BulkSaveConfirmResult, error)
}

// ReusableBankHandler serves /recruiter/question-bank (WS-1A).
type ReusableBankHandler struct {
	service ReusableBankService
	// QB2 serves the Question Bank 2.0 routes (spec/SPEC-question-bank-v2.md); nil leaves them unregistered.
	QB2 *QBank2Handler
}

func NewReusableBankHandler(service ReusableBankService) *ReusableBankHandler {
	return &ReusableBankHandler{service: service}
}

type ReusableQuestionCreateRequest struct {
	Content        string     `json:"content"`
	Tags           []string   `json:"tags,omitempty"`
	TopicID        *uuid.UUID `json:"topic_id,omitempty" format:"uuid"`
	LevelID        *uuid.UUID `json:"level_id,omitempty" format:"uuid"`
	Difficulty     *string    `json:"difficulty,omitempty"`
	QuestionType   *string    `json:"question_type,omitempty"`
	RubricID       *uuid.UUID `json:"rubric_id,omitempty" format:"uuid"`
	ExpectedAnswer *string    `json:"expected_answer,omitempty"`
	AllowSimilar   bool       `json:"allow_similar,omitempty"`
	// CustomFields holds the values of the account's custom fields; required fields must be present.
	CustomFields map[string]any `json:"custom_fields,omitempty"`
}

type ReusableQuestionUpdateRequest struct {
	ExpectedUpdatedAt *time.Time      `json:"expected_updated_at" format:"date-time"`
	Content           *string         `json:"content,omitempty"`
	Tags              json.RawMessage `json:"tags,omitempty" swaggertype:"array,string"`
	TopicID           json.RawMessage `json:"topic_id,omitempty" swaggertype:"string" format:"uuid"`
	LevelID           json.RawMessage `json:"level_id,omitempty" swaggertype:"string" format:"uuid"`
	Difficulty        json.RawMessage `json:"difficulty,omitempty" swaggertype:"string"`
	QuestionType      json.RawMessage `json:"question_type,omitempty" swaggertype:"string"`
	RubricID          json.RawMessage `json:"rubric_id,omitempty" swaggertype:"string" format:"uuid"`
	ExpectedAnswer    json.RawMessage `json:"expected_answer,omitempty" swaggertype:"string"`
	IsActive          *bool           `json:"is_active,omitempty"`
}

type BulkSavePreviewRequest struct {
	PostingID       uuid.UUID   `json:"posting_id" format:"uuid"`
	CoreQuestionIDs []uuid.UUID `json:"core_question_ids"`
	Tags            []string    `json:"tags,omitempty"`
	Difficulty      *string     `json:"difficulty,omitempty"`
	SkipSemantic    bool        `json:"skip_semantic,omitempty"`
}

type BulkClassifyRequest struct {
	PostingID       uuid.UUID   `json:"posting_id" format:"uuid"`
	CoreQuestionIDs []uuid.UUID `json:"core_question_ids"`
	FrameworkID     *uuid.UUID  `json:"framework_id,omitempty" format:"uuid"`
}

type AdminUpsertFrameworkRequest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	SourceURL   string `json:"source_url"`
	RawContent  string `json:"raw_content"`
	IsDefault   bool   `json:"is_default"`
	IsActive    *bool  `json:"is_active,omitempty"`
}

type ClassificationFrameworksResponse struct {
	Frameworks []domain.ClassificationFramework `json:"frameworks"`
}

type BulkSaveConfirmItemRequest struct {
	CoreQuestionID    uuid.UUID       `json:"core_question_id" format:"uuid"`
	Action            string          `json:"action" enums:"save_new,skip,replace_old,merge_tags"`
	TargetID          *uuid.UUID      `json:"target_id,omitempty" format:"uuid"`
	ExpectedUpdatedAt *time.Time      `json:"expected_updated_at,omitempty" format:"date-time"`
	Tags              json.RawMessage `json:"tags,omitempty" swaggertype:"array,string"`
	TopicID           json.RawMessage `json:"topic_id,omitempty" swaggertype:"string" format:"uuid"`
	LevelID           json.RawMessage `json:"level_id,omitempty" swaggertype:"string" format:"uuid"`
	Difficulty        json.RawMessage `json:"difficulty,omitempty" swaggertype:"string"`
	QuestionType      json.RawMessage `json:"question_type,omitempty" swaggertype:"string"`
}

type BulkSaveConfirmRequest struct {
	PostingID uuid.UUID                    `json:"posting_id" format:"uuid"`
	PreviewID *uuid.UUID                   `json:"preview_id,omitempty" format:"uuid"`
	Items     []BulkSaveConfirmItemRequest `json:"items"`
	// CustomFields are given to every new question this request saves.
	CustomFields map[string]any `json:"custom_fields,omitempty"`
}

type ReusableBankTagsResponse struct {
	Tags []string `json:"tags"`
}

type ReusableBankTopicsResponse struct {
	Topics []domain.Topic `json:"topics"`
}

type CreateSubtopicRequest struct {
	ParentID *uuid.UUID `json:"parent_id,omitempty"`
	Name     string     `json:"name"`
}

type AdminCreateTopicRequest struct {
	ParentID *uuid.UUID `json:"parent_id,omitempty"`
	Name     string     `json:"name"`
}

type AdminUpdateTopicRequest struct {
	Name string `json:"name"`
}

func reusableBankUser(c *gin.Context) (uuid.UUID, string, bool) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return uuid.Nil, "", false
	}
	return user.ID, user.Role, true
}

func reusableBankID(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeReusableQuestionNotFound, "question not found"))
		return uuid.Nil, false
	}
	return id, true
}

func decodeStrictJSON(c *gin.Context, maxBytes int64, target any) bool {
	if c.ContentType() != "application/json" {
		response.Error(c, apperror.New(apperror.CodeValidation, "Content-Type must be application/json"))
		return false
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBytes)
	decoder := json.NewDecoder(c.Request.Body)
	decoder.DisallowUnknownFields()
	var extra any
	if decoder.Decode(target) != nil || decoder.Decode(&extra) != io.EOF {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid request body"))
		return false
	}
	return true
}

func parseReusableBankListQuery(c *gin.Context) (domain.ListQuery, bool) {
	var q domain.ListQuery
	bad := func(msg string) (domain.ListQuery, bool) {
		response.Error(c, apperror.New(apperror.CodeValidation, msg))
		return domain.ListQuery{}, false
	}
	single := func(name string) (string, bool, bool) {
		values, exists := c.GetQueryArray(name)
		if !exists {
			return "", false, true
		}
		return values[0], true, len(values) == 1
	}

	for name, target := range map[string]*string{
		"status":        &q.Status,
		"search":        &q.Search,
		"difficulty":    &q.Difficulty,
		"question_type": &q.QuestionType,
		"sort":          &q.Sort,
	} {
		val, exists, once := single(name)
		if exists && !once {
			return bad("invalid " + name + " filter")
		}
		*target = val
	}

	if raw, exists, once := single("ready_only"); exists {
		if !once {
			return bad("invalid ready_only filter")
		}
		parsed, err := strconv.ParseBool(raw)
		if err != nil {
			return bad("invalid ready_only filter")
		}
		q.ReadyOnly = parsed
	}

	for _, u := range []struct {
		name   string
		target **uuid.UUID
	}{
		{"level_id", &q.LevelID},
		{"rubric_id", &q.RubricID},
	} {
		raw, exists, once := single(u.name)
		if !exists || raw == "" {
			continue
		}
		if !once {
			return bad("invalid " + u.name + " filter")
		}
		parsed, err := uuid.Parse(raw)
		if err != nil {
			return bad("invalid " + u.name + " filter")
		}
		*u.target = &parsed
	}

	q.Tags = append(append([]string{}, c.QueryArray("tags")...), c.QueryArray("tags[]")...)
	if raw, exists, once := single("topic_path"); exists && raw != "" {
		if !once {
			return bad("invalid topic_path filter")
		}
		q.TopicPath = raw
	}

	rawMetrics := append(append([]string{}, c.QueryArray("metric_ids")...), c.QueryArray("metric_ids[]")...)
	if len(rawMetrics) > 0 {
		q.MetricIDs = make([]uuid.UUID, 0, len(rawMetrics))
		for _, raw := range rawMetrics {
			parsed, err := uuid.Parse(raw)
			if err != nil {
				return bad("invalid metric_ids filter")
			}
			q.MetricIDs = append(q.MetricIDs, parsed)
		}
	}

	for _, p := range []struct {
		name     string
		target   *int32
		min, max int64
	}{
		{"limit", &q.Limit, 1, domain.MaxPageLimit},
		{"offset", &q.Offset, 0, 2147483647},
	} {
		raw, exists, once := single(p.name)
		if !exists {
			continue
		}
		val, err := strconv.ParseInt(raw, 10, 32)
		if !once || err != nil || val < p.min || val > p.max {
			return bad("invalid pagination parameters")
		}
		*p.target = int32(val)
	}

	return q, true
}

// List godoc
// @Summary List questions in the Recruiter's private Question Bank
// @Description Paginated list with search, tag (AND), metric (OR), level, difficulty, rubric, status, and ready_only filters, plus single-request summary counts.
// @Tags recruiter-question-bank
// @Produce json
// @Security SessionCookie
// @Param status query string false "active (default), archived, or needs_attention" Enums(active, archived, needs_attention)
// @Param ready_only query bool false "Filter strictly to questions ready to import into a posting"
// @Param search query string false "Substring search on question content"
// @Param tags query []string false "Tags filter (AND semantics)"
// @Param level_id query string false "Seniority level ID" format(uuid)
// @Param difficulty query string false "easy, medium, or hard" Enums(easy, medium, hard)
// @Param rubric_id query string false "Scoring guide ID" format(uuid)
// @Param metric_ids query []string false "Evaluation area metric IDs (OR semantics)"
// @Param sort query string false "updated_desc (default), created_desc, or most_used" Enums(updated_desc, created_desc, most_used)
// @Param limit query int false "Page size (1-100)" default(20)
// @Param offset query int false "Items to skip" default(0)
// @Success 200 {object} response.Envelope{data=domain.ListResult}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /recruiter/question-bank [get]
func (h *ReusableBankHandler) List(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	query, ok := parseReusableBankListQuery(c)
	if !ok {
		return
	}
	res, err := h.service.List(c.Request.Context(), userID, role, query)
	if err != nil {
		response.Error(c, err)
		return
	}
	if res.Items == nil {
		res.Items = []domain.Question{}
	}
	response.OK(c, res)
}

// ListTags godoc
// @Summary List distinct tags in the Recruiter's active Question Bank
// @Tags recruiter-question-bank
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=ReusableBankTagsResponse}
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /recruiter/question-bank/tags [get]
func (h *ReusableBankHandler) ListTags(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	tags, err := h.service.ListTags(c.Request.Context(), userID, role)
	if err != nil {
		response.Error(c, err)
		return
	}
	if tags == nil {
		tags = []string{}
	}
	response.OK(c, ReusableBankTagsResponse{Tags: tags})
}

func (h *ReusableBankHandler) ListTopics(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	topics, err := h.service.ListTopics(c.Request.Context(), userID, role)
	if err != nil {
		response.Error(c, err)
		return
	}
	if topics == nil {
		topics = []domain.Topic{}
	}
	response.OK(c, ReusableBankTopicsResponse{Topics: topics})
}

func (h *ReusableBankHandler) CreateTopic(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var req CreateSubtopicRequest
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &req) {
		return
	}
	created, err := h.service.CreateCustomSubtopic(c.Request.Context(), userID, role, req.ParentID, req.Name)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, created)
}

// RenameTopic renames one of the recruiter's own topics.
func (h *ReusableBankHandler) RenameTopic(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid topic id"))
		return
	}
	var req AdminUpdateTopicRequest
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &req) {
		return
	}
	updated, err := h.service.RenameCustomTopic(c.Request.Context(), userID, role, id, req.Name)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, updated)
}

// DeleteTopic deletes one of the recruiter's own, empty topics.
func (h *ReusableBankHandler) DeleteTopic(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid topic id"))
		return
	}
	if err := h.service.DeleteCustomTopic(c.Request.Context(), userID, role, id); err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

func (h *ReusableBankHandler) AdminListTopics(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	topics, err := h.service.AdminListTopics(c.Request.Context(), role)
	if err != nil {
		response.Error(c, err)
		return
	}
	if topics == nil {
		topics = []domain.Topic{}
	}
	response.OK(c, ReusableBankTopicsResponse{Topics: topics})
}

func (h *ReusableBankHandler) AdminCreateTopic(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var req AdminCreateTopicRequest
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &req) {
		return
	}
	created, err := h.service.AdminCreateTopic(c.Request.Context(), role, req.ParentID, req.Name)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, created)
}

func (h *ReusableBankHandler) AdminUpdateTopic(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := reusableBankID(c)
	if !ok {
		return
	}
	var req AdminUpdateTopicRequest
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &req) {
		return
	}
	updated, err := h.service.AdminUpdateTopic(c.Request.Context(), role, id, req.Name)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, updated)
}

func (h *ReusableBankHandler) AdminDeleteTopic(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := reusableBankID(c)
	if !ok {
		return
	}
	if err := h.service.AdminDeleteTopic(c.Request.Context(), role, id); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *ReusableBankHandler) ListFrameworks(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	frameworks, err := h.service.ListFrameworks(c.Request.Context(), userID, role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, ClassificationFrameworksResponse{Frameworks: frameworks})
}

func (h *ReusableBankHandler) AdminListFrameworks(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	frameworks, err := h.service.AdminListFrameworks(c.Request.Context(), role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, ClassificationFrameworksResponse{Frameworks: frameworks})
}

func (h *ReusableBankHandler) AdminCreateFramework(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var req AdminUpsertFrameworkRequest
	if !decodeStrictJSON(c, reusableBankPreviewBodyLimit, &req) {
		return
	}
	isActive := true
	if req.IsActive != nil {
		isActive = *req.IsActive
	}
	created, err := h.service.AdminCreateFramework(c.Request.Context(), role, domain.UpsertFrameworkInput{
		Name:        req.Name,
		Description: req.Description,
		SourceURL:   req.SourceURL,
		RawContent:  req.RawContent,
		IsDefault:   req.IsDefault,
		IsActive:    isActive,
	})
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, created)
}

func (h *ReusableBankHandler) AdminUpdateFramework(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := reusableBankID(c)
	if !ok {
		return
	}
	var req AdminUpsertFrameworkRequest
	if !decodeStrictJSON(c, reusableBankPreviewBodyLimit, &req) {
		return
	}
	isActive := true
	if req.IsActive != nil {
		isActive = *req.IsActive
	}
	updated, err := h.service.AdminUpdateFramework(c.Request.Context(), role, id, domain.UpsertFrameworkInput{
		Name:        req.Name,
		Description: req.Description,
		SourceURL:   req.SourceURL,
		RawContent:  req.RawContent,
		IsDefault:   req.IsDefault,
		IsActive:    isActive,
	})
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, updated)
}

func (h *ReusableBankHandler) AdminSetDefaultFramework(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := reusableBankID(c)
	if !ok {
		return
	}
	if err := h.service.AdminSetDefaultFramework(c.Request.Context(), role, id); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *ReusableBankHandler) AdminDeleteFramework(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := reusableBankID(c)
	if !ok {
		return
	}
	if err := h.service.AdminDeleteFramework(c.Request.Context(), role, id); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// Create godoc
// @Summary Create a question in the Recruiter's private Question Bank
// @Description Validates content and reference answer, checks exact and near-duplicate active items (returning 409 with error.details.existing), and enforces the 1,000 active question capacity cap. Trusted Origin required; body limit 16 KiB.
// @Tags recruiter-question-bank
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param body body ReusableQuestionCreateRequest true "Question to create"
// @Success 201 {object} response.Envelope{data=domain.Question}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /recruiter/question-bank [post]
func (h *ReusableBankHandler) Create(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var req ReusableQuestionCreateRequest
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &req) {
		return
	}
	if h.QB2 != nil && role == "recruiter" {
		present := map[string]bool{
			"difficulty":    req.Difficulty != nil && strings.TrimSpace(*req.Difficulty) != "",
			"question_type": req.QuestionType != nil && strings.TrimSpace(*req.QuestionType) != "",
			"level":         req.LevelID != nil,
			"topic":         req.TopicID != nil,
			"labels":        len(req.Tags) > 0,
		}
		if err := h.QB2.svc.CheckRequiredOnCreate(c.Request.Context(), userID, present); err != nil {
			response.Error(c, err)
			return
		}
	}
	var custom map[string]any
	if h.QB2 != nil && role == "recruiter" {
		cleaned, err := h.QB2.svc.PrepareCreateCustom(c.Request.Context(), userID, req.CustomFields)
		if err != nil {
			response.Error(c, err)
			return
		}
		custom = cleaned
	}
	created, err := h.service.Create(c.Request.Context(), userID, role, domain.CreateInput{
		Content:        req.Content,
		Tags:           req.Tags,
		TopicID:        req.TopicID,
		LevelID:        req.LevelID,
		Difficulty:     req.Difficulty,
		QuestionType:   req.QuestionType,
		RubricID:       req.RubricID,
		ExpectedAnswer: req.ExpectedAnswer,
		AllowSimilar:   req.AllowSimilar,
	})
	if err != nil {
		response.Error(c, err)
		return
	}
	if len(custom) > 0 {
		if err := h.QB2.svc.SaveCustomOnCreate(c.Request.Context(), userID, created.ID, created.UpdatedAt, custom); err != nil {
			response.Error(c, err)
			return
		}
	}
	response.Created(c, created)
}

// Update godoc
// @Summary Edit, archive, or restore a question in the Recruiter's private Question Bank
// @Description Requires expected_updated_at for optimistic concurrency. Editing content or metadata while archived returns 409 QUESTION_BANK_ARCHIVED. Restoring enforces the 1,000 active cap and active-hash uniqueness. Archiving an already-archived item with matching expected_updated_at is an idempotent 200 no-op. Trusted Origin required; body limit 16 KiB.
// @Tags recruiter-question-bank
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Reusable question ID" format(uuid)
// @Param body body ReusableQuestionUpdateRequest true "Fields to update"
// @Success 200 {object} response.Envelope{data=domain.Question}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /recruiter/question-bank/{id} [patch]
func (h *ReusableBankHandler) Update(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := reusableBankID(c)
	if !ok {
		return
	}
	var req ReusableQuestionUpdateRequest
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &req) {
		return
	}
	patch := domain.UpdatePatch{
		Content:           req.Content,
		SetTags:           req.Tags != nil,
		SetTopic:          req.TopicID != nil,
		SetLevel:          req.LevelID != nil,
		SetDifficulty:     req.Difficulty != nil,
		SetQuestionType:   req.QuestionType != nil,
		SetRubric:         req.RubricID != nil,
		SetExpectedAnswer: req.ExpectedAnswer != nil,
		IsActive:          req.IsActive,
	}
	if req.ExpectedUpdatedAt != nil {
		patch.ExpectedUpdatedAt = *req.ExpectedUpdatedAt
	}
	if patch.SetTags && json.Unmarshal(req.Tags, &patch.Tags) != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid tags field"))
		return
	}
	if patch.SetTopic && json.Unmarshal(req.TopicID, &patch.TopicID) != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid topic_id field"))
		return
	}
	if patch.SetLevel && json.Unmarshal(req.LevelID, &patch.LevelID) != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid level_id field"))
		return
	}
	if patch.SetDifficulty && json.Unmarshal(req.Difficulty, &patch.Difficulty) != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid difficulty field"))
		return
	}
	if patch.SetQuestionType && json.Unmarshal(req.QuestionType, &patch.QuestionType) != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid question_type field"))
		return
	}
	if patch.SetRubric && json.Unmarshal(req.RubricID, &patch.RubricID) != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid rubric_id field"))
		return
	}
	if patch.SetExpectedAnswer && json.Unmarshal(req.ExpectedAnswer, &patch.ExpectedAnswer) != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid expected_answer field"))
		return
	}

	updated, err := h.service.Update(c.Request.Context(), userID, role, id, patch)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, updated)
}

// Delete godoc
// @Summary Permanently delete a question from the Recruiter's private Question Bank
// @Description Permanently deletes an active or archived question. Trusted Origin required.
// @Tags recruiter-question-bank
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Reusable question ID" format(uuid)
// @Success 204
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /recruiter/question-bank/{id} [delete]
func (h *ReusableBankHandler) Delete(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := reusableBankID(c)
	if !ok {
		return
	}
	if err := h.service.Delete(c.Request.Context(), userID, role, id); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// BulkSavePreview godoc
// @Summary Preview saving 1-50 questions from an owned Job Posting into the Recruiter's Question Bank
// @Description Reads questions authoritatively from the posting (any posting status allowed), auto-populates level_id from the posting JD, and classifies each question into new, exact_duplicate, or similar against both the active Bank and earlier items in the batch. Body limit 64 KiB.
// @Tags recruiter-question-bank
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param body body BulkSavePreviewRequest true "Posting and question IDs to preview"
// @Success 200 {object} response.Envelope{data=domain.BulkSavePreviewResult}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 429 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /recruiter/question-bank/bulk-save/preview [post]
func (h *ReusableBankHandler) BulkSavePreview(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var req BulkSavePreviewRequest
	if !decodeStrictJSON(c, reusableBankPreviewBodyLimit, &req) {
		return
	}
	res, err := h.service.BulkSavePreview(c.Request.Context(), userID, role, domain.BulkSavePreviewInput{
		PostingID:       req.PostingID,
		CoreQuestionIDs: req.CoreQuestionIDs,
		Tags:            req.Tags,
		Difficulty:      req.Difficulty,
		SkipSemantic:    req.SkipSemantic,
	})
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, res)
}

func (h *ReusableBankHandler) BulkSaveClassify(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var req BulkClassifyRequest
	if !decodeStrictJSON(c, reusableBankPreviewBodyLimit, &req) {
		return
	}
	res, err := h.service.BulkClassify(c.Request.Context(), userID, role, domain.BulkClassifyInput{
		PostingID:       req.PostingID,
		CoreQuestionIDs: req.CoreQuestionIDs,
		FrameworkID:     nil,
	})
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, res)
}

// BulkSaveConfirm godoc
// @Summary Atomically confirm saving 1-50 posting questions into the Recruiter's Question Bank
// @Description Applies per-item decisions (save_new, skip, replace_old with target_id and expected_updated_at), enforces the 1,000 active cap and Global Lock Hierarchy, and returns per-item outcomes. Body limit 256 KiB.
// @Tags recruiter-question-bank
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param body body BulkSaveConfirmRequest true "Per-item save decisions"
// @Success 200 {object} response.Envelope{data=domain.BulkSaveConfirmResult}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 429 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /recruiter/question-bank/bulk-save/confirm [post]
func (h *ReusableBankHandler) BulkSaveConfirm(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var req BulkSaveConfirmRequest
	if !decodeStrictJSON(c, reusableBankConfirmBodyLimit, &req) {
		return
	}
	items := make([]domain.BulkSaveConfirmItem, 0, len(req.Items))
	for _, raw := range req.Items {
		item := domain.BulkSaveConfirmItem{
			CoreQuestionID:    raw.CoreQuestionID,
			Action:            raw.Action,
			TargetID:          raw.TargetID,
			ExpectedUpdatedAt: raw.ExpectedUpdatedAt,
			HasTags:           raw.Tags != nil,
			HasTopicID:        raw.TopicID != nil,
			HasLevelID:        raw.LevelID != nil,
			HasDifficulty:     raw.Difficulty != nil,
			HasQuestionType:   raw.QuestionType != nil,
		}
		if item.HasTags && json.Unmarshal(raw.Tags, &item.Tags) != nil {
			response.Error(c, apperror.New(apperror.CodeValidation, "invalid tags field"))
			return
		}
		if item.HasTopicID && json.Unmarshal(raw.TopicID, &item.TopicID) != nil {
			response.Error(c, apperror.New(apperror.CodeValidation, "invalid topic_id field"))
			return
		}
		if item.HasLevelID && json.Unmarshal(raw.LevelID, &item.LevelID) != nil {
			response.Error(c, apperror.New(apperror.CodeValidation, "invalid level_id field"))
			return
		}
		if item.HasDifficulty && json.Unmarshal(raw.Difficulty, &item.Difficulty) != nil {
			response.Error(c, apperror.New(apperror.CodeValidation, "invalid difficulty field"))
			return
		}
		if item.HasQuestionType && json.Unmarshal(raw.QuestionType, &item.QuestionType) != nil {
			response.Error(c, apperror.New(apperror.CodeValidation, "invalid question_type field"))
			return
		}
		items = append(items, item)
	}
	var custom map[string]any
	if h.QB2 != nil && role == "recruiter" && slices.ContainsFunc(items, isNewSave) {
		var err error
		if custom, err = h.bulkSaveRequired(c.Request.Context(), userID, items, req.CustomFields); err != nil {
			response.Error(c, err)
			return
		}
	}
	res, err := h.service.BulkSaveConfirm(c.Request.Context(), userID, role, domain.BulkSaveConfirmInput{
		PostingID:      req.PostingID,
		PreviewID:      req.PreviewID,
		Items:          items,
		IdempotencyKey: strings.TrimSpace(c.GetHeader("Idempotency-Key")),
	})
	if err != nil {
		response.Error(c, err)
		return
	}
	if err := h.saveBulkCustom(c.Request.Context(), userID, res.Outcomes, custom); err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, res)
}

func isNewSave(item domain.BulkSaveConfirmItem) bool { return item.Action == domain.ActionSaveNew }

// bulkSaveRequired holds a bulk save to the fields the Recruiter made mandatory, as a question written by hand
// is. The level comes from the posting unless the request clears it. It returns the custom values to store.
func (h *ReusableBankHandler) bulkSaveRequired(ctx context.Context, userID uuid.UUID, items []domain.BulkSaveConfirmItem, custom map[string]any) (map[string]any, error) {
	for _, item := range items {
		if !isNewSave(item) {
			continue
		}
		present := map[string]bool{
			"difficulty":    item.Difficulty != nil && *item.Difficulty != "",
			"question_type": item.QuestionType != nil && *item.QuestionType != "",
			"level":         !item.HasLevelID || item.LevelID != nil,
			"topic":         item.TopicID != nil,
			"labels":        len(item.Tags) > 0,
		}
		if err := h.QB2.svc.CheckRequiredOnCreate(ctx, userID, present); err != nil {
			return nil, err
		}
	}
	return h.QB2.svc.PrepareCreateCustom(ctx, userID, custom)
}

// saveBulkCustom stores the custom values on the questions the bulk save created.
func (h *ReusableBankHandler) saveBulkCustom(ctx context.Context, userID uuid.UUID, outcomes []domain.BulkSaveOutcome, custom map[string]any) error {
	if len(custom) == 0 {
		return nil
	}
	for _, outcome := range outcomes {
		if outcome.Status != "saved" || outcome.QuestionID == nil {
			continue
		}
		if err := h.QB2.svc.SaveCustomOnSaved(ctx, userID, *outcome.QuestionID, custom); err != nil {
			return err
		}
	}
	return nil
}
