package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type QuestionBankService interface {
	WriteQuestion(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, questionID *uuid.UUID, patch domain.QuestionPatch) (domain.QuestionMutation, error)
	ApplyRubric(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, request domain.BulkRubricRequest) (domain.BankMutation, error)
	ImportFromBank(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, questionIDs []uuid.UUID) (domain.ImportFromBankResult, error)
	List(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID) (domain.Bank, error)
	Generate(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID) (domain.BankMutation, error)
	GenerateWithCount(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, count *int) (domain.BankMutation, error)
	Add(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, content string) (domain.BankQuestion, error)
	Update(ctx context.Context, recruiterID uuid.UUID, role string, postingID, questionID uuid.UUID, content string) (domain.BankQuestion, error)
	Delete(ctx context.Context, recruiterID uuid.UUID, role string, postingID, questionID uuid.UUID) error
}

// GenerateQuestionsRequest is the optional body of POST /job-postings/{id}/questions/generate.
type GenerateQuestionsRequest struct {
	Count *int `json:"count,omitempty"`
}
type QuestionBankHandler struct {
	service          QuestionBankService
	generationBudget time.Duration
}

func NewQuestionBankHandler(service QuestionBankService, generationBudget time.Duration) *QuestionBankHandler {
	return &QuestionBankHandler{service: service, generationBudget: generationBudget}
}

// QuestionRequest is the body of add and edit. Content is a pointer so a missing field differs from "".
type QuestionRequest struct {
	Content *string `json:"content"`
	// Difficulty is easy, medium or hard (KAN-412); omitted keeps the stored step, a new question starts at medium.
	Difficulty       *string         `json:"difficulty,omitempty" enums:"easy,medium,hard"`
	RubricID         json.RawMessage `json:"rubric_id" swaggertype:"string" format:"uuid"`
	ExpectedAnswer   json.RawMessage `json:"expected_answer" swaggertype:"string"`
	PreviousRevision string          `json:"previous_revision,omitempty"`
}

// questionBankResponse makes sure an empty bank is `{"questions": []}`, never null.
func questionBankResponse(result domain.BankMutation) domain.BankMutation {
	if result.Questions == nil {
		result.Questions = []domain.BankQuestion{}
	}
	return result
}

func questionBankUser(c *gin.Context) (uuid.UUID, string, bool) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return uuid.Nil, "", false
	}
	return user.ID, user.Role, true
}

func questionBankID(c *gin.Context, param, thing string) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param(param))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid "+thing+" ID"))
		return uuid.Nil, false
	}
	return id, true
}

func questionBankJSON(c *gin.Context, target any) bool {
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

// decodeOptionalQuestionBankJSON handles endpoints whose JSON body is optional even under chunked
// transfer encoding or HTTP/2 (where ContentLength may be -1). Empty/whitespace-only bodies succeed
// without requiring Content-Type: application/json; non-empty bodies enforce strict JSON decoding.
func decodeOptionalQuestionBankJSON(c *gin.Context, target any) bool {
	if c.Request.Body == nil || c.Request.ContentLength == 0 {
		return true
	}
	body := http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
	raw, err := io.ReadAll(body)
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "request body must be valid JSON up to 16 KiB"))
		return false
	}
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return true
	}
	mediaType, _, err := mime.ParseMediaType(c.GetHeader("Content-Type"))
	if err != nil || !strings.EqualFold(mediaType, "application/json") {
		response.Error(c, apperror.New(apperror.CodeValidation, "Content-Type must be application/json"))
		return false
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.DisallowUnknownFields()
	if err := dec.Decode(target); err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "request body must be valid JSON with known fields only"))
		return false
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		response.Error(c, apperror.New(apperror.CodeValidation, "request body must contain a single JSON object"))
		return false
	}
	return true
}

func questionBankPatch(c *gin.Context) (domain.QuestionPatch, bool) {
	var req QuestionRequest
	if !questionBankJSON(c, &req) {
		return domain.QuestionPatch{}, false
	}
	p := domain.QuestionPatch{Content: req.Content, Difficulty: req.Difficulty, SetRubric: req.RubricID != nil, SetExpectedAnswer: req.ExpectedAnswer != nil, PreviousRevision: req.PreviousRevision}
	if (p.SetRubric && json.Unmarshal(req.RubricID, &p.RubricID) != nil) || (p.SetExpectedAnswer && json.Unmarshal(req.ExpectedAnswer, &p.ExpectedAnswer) != nil) {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid grading fields"))
		return p, false
	}
	return p, true
}

// List godoc
// @Summary List the core-question bank of your own job posting
// @Description Recruiter only. Candidates never receive the bank. Each question carries its difficulty (easy, medium or hard), rubric_id, expected_answer (both null until set) and grading_incomplete, which is true until the question has both. Also returns whether the bank can still change (while a confirmed bank is pending or rejected), the server limits and the metric coverage of the bank (passes, covered of total, missing metrics with the system rubrics that would cover them): a posting is submitted and approved only when it passes. difficulty_gaps lists the active metrics the bank covers without every difficulty step, as a hint only.
// @Tags job-posting-questions
// @Produce json
// @Security SessionCookie
// @Param id path string true "Job posting ID"
// @Success 200 {object} response.Envelope{data=domain.Bank}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id}/questions [get]
func (h *QuestionBankHandler) List(c *gin.Context) {
	userID, role, ok := questionBankUser(c)
	if !ok {
		return
	}
	postingID, ok := questionBankID(c, "id", "job posting")
	if !ok {
		return
	}
	bank, err := h.service.List(c.Request.Context(), userID, role, postingID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, bank)
}

// Generate godoc
// @Summary Generate or append core questions for your own job posting
// @Description Recruiter only. Appends AI-generated questions (defaulting to the configured batch size, or the optional body `count` clamped to remaining room up to 100) while avoiding duplicates against existing posting questions. The model proposes a difficulty for each question. Only while the posting is pending or rejected. Requires confirmed requirements. Generating never submits the posting for review. Trusted Origin required.
// @Tags job-posting-questions
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job posting ID"
// @Param request body GenerateQuestionsRequest false "Optional count of questions to append (1..50)"
// @Success 201 {object} response.Envelope{data=domain.BankMutation}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 429 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 502 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id}/questions/generate [post]
func (h *QuestionBankHandler) Generate(c *gin.Context) {
	userID, role, ok := questionBankUser(c)
	if !ok {
		return
	}
	postingID, ok := questionBankID(c, "id", "job posting")
	if !ok {
		return
	}
	var req GenerateQuestionsRequest
	if !decodeOptionalQuestionBankJSON(c, &req) {
		return
	}
	cancel, ok := generationDeadline(c, h.generationBudget)
	if !ok {
		return
	}
	defer cancel()
	result, err := h.service.GenerateWithCount(c.Request.Context(), userID, role, postingID, req.Count)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, questionBankResponse(result))
}

// Import godoc
// @Summary Import ready questions from your private Question Bank into a job posting
// @Description Recruiter only, while the posting is pending or rejected. Snapshots up to 50 ready Bank questions into core_questions with non-cascading source_bank_question_id provenance, skipping items already in the posting or not ready. Each snapshot keeps the Bank question's difficulty, or medium when it has none. Trusted Origin required; body limit 64 KiB.
// @Tags job-posting-questions
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job posting ID"
// @Param request body domain.ImportFromBankRequest true "1 to 50 Question Bank IDs to import"
// @Success 200 {object} response.Envelope{data=domain.ImportFromBankResult}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 429 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /job-postings/{id}/questions/import [post]
func (h *QuestionBankHandler) Import(c *gin.Context) {
	userID, role, ok := questionBankUser(c)
	if !ok {
		return
	}
	postingID, ok := questionBankID(c, "id", "job posting")
	if !ok {
		return
	}
	var req domain.ImportFromBankRequest
	if !decodeStrictJSON(c, 64<<10, &req) {
		return
	}
	res, err := h.service.ImportFromBank(c.Request.Context(), userID, role, postingID, req.QuestionIDs)
	if err != nil {
		response.Error(c, err)
		return
	}
	if res.Questions == nil {
		res.Questions = []domain.BankQuestion{}
	}
	response.OK(c, res)
}

// Add godoc
// @Summary Add a question to your own job posting
// @Description Recruiter only, while the posting is pending or rejected (works even when the posting has 0 questions, up to the 100-question pool cap). Trusted Origin required. Unknown fields reject the whole request.
// @Tags job-posting-questions
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job posting ID"
// @Param request body QuestionRequest true "Fields to set (at least one on PATCH); null clears grading fields; changing rubric requires expected_answer; previous_revision detects stale edits; body limit 16 KiB"
// @Success 201 {object} response.Envelope{data=domain.QuestionMutation}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id}/questions [post]
func (h *QuestionBankHandler) Add(c *gin.Context) {
	userID, role, ok := questionBankUser(c)
	if !ok {
		return
	}
	postingID, ok := questionBankID(c, "id", "job posting")
	if !ok {
		return
	}
	patch, ok := questionBankPatch(c)
	if !ok {
		return
	}
	question, err := h.service.WriteQuestion(c.Request.Context(), userID, role, postingID, nil, patch)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, question)
}

// Update godoc
// @Summary Edit question content, rubric or expected answer in your own bank
// @Description Recruiter only, while the posting is pending or rejected. Trusted Origin required. Unknown fields reject the whole request.
// @Tags job-posting-questions
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job posting ID"
// @Param questionId path string true "Question ID"
// @Param request body QuestionRequest true "Fields to set (at least one on PATCH); null clears grading fields; changing rubric requires expected_answer; previous_revision detects stale edits; body limit 16 KiB"
// @Success 200 {object} response.Envelope{data=domain.QuestionMutation}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id}/questions/{questionId} [patch]
func (h *QuestionBankHandler) Update(c *gin.Context) {
	userID, role, ok := questionBankUser(c)
	if !ok {
		return
	}
	postingID, ok := questionBankID(c, "id", "job posting")
	if !ok {
		return
	}
	questionID, ok := questionBankID(c, "questionId", "question")
	if !ok {
		return
	}
	patch, ok := questionBankPatch(c)
	if !ok {
		return
	}
	question, err := h.service.WriteQuestion(c.Request.Context(), userID, role, postingID, &questionID, patch)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, question)
}

// Delete godoc
// @Summary Delete a question from the bank of your own job posting
// @Description Recruiter only, while the posting is pending or rejected. A question already used by an interview cannot be deleted. Trusted Origin required.
// @Tags job-posting-questions
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job posting ID"
// @Param questionId path string true "Question ID"
// @Success 204
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id}/questions/{questionId} [delete]
func (h *QuestionBankHandler) Delete(c *gin.Context) {
	userID, role, ok := questionBankUser(c)
	if !ok {
		return
	}
	postingID, ok := questionBankID(c, "id", "job posting")
	if !ok {
		return
	}
	questionID, ok := questionBankID(c, "questionId", "question")
	if !ok {
		return
	}
	if err := h.service.Delete(c.Request.Context(), userID, role, postingID, questionID); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// generationDeadline bounds a request that may call the LLM by budget: the configured timeout and
// retry budget plus time to save and respond. Call the returned cancel when ok.
func generationDeadline(c *gin.Context, budget time.Duration) (context.CancelFunc, bool) {
	if !roleWriteDeadline(c, budget) {
		return nil, false
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), budget)
	c.Request = c.Request.WithContext(ctx)
	return cancel, true
}

// ApplyRubric godoc
// @Summary Apply an active system or own rubric to selected questions atomically
// @Description Recruiter only. Pending/rejected posting only. Clears expected_answer only when the rubric changes, requiring a new review. Previous revisions are mandatory for every selected question. Foreign, missing and archived rubrics all return RUBRIC_NOT_FOUND. Trusted Origin required; body limit 16 KiB.
// @Tags job-posting-questions
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job posting ID"
// @Param request body domain.BulkRubricRequest true "1 to 100 distinct question IDs and previous revisions"
// @Success 200 {object} response.Envelope{data=domain.BankMutation}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /job-postings/{id}/questions/apply-rubric [post]
func (h *QuestionBankHandler) ApplyRubric(c *gin.Context) {
	userID, role, ok := questionBankUser(c)
	if !ok {
		return
	}
	postingID, ok := questionBankID(c, "id", "job posting")
	if !ok {
		return
	}
	var req domain.BulkRubricRequest
	if !questionBankJSON(c, &req) {
		return
	}
	result, err := h.service.ApplyRubric(c.Request.Context(), userID, role, postingID, req)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, questionBankResponse(result))
}
