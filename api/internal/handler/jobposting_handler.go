package handler

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type JobPostingService interface {
	Create(ctx context.Context, recruiterID uuid.UUID, role string, input domain.CreateInput) (domain.JobPosting, error)
	List(ctx context.Context, recruiterID uuid.UUID, role string, filter domain.ListFilter) ([]domain.Summary, int64, error)
	Quota(ctx context.Context, recruiterID uuid.UUID, role string) (domain.Quota, error)
	Get(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.JobPosting, error)
	Update(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID, patch domain.Edit) (domain.JobPosting, error)
	QuestionImpact(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID, draft domain.Draft, language string) (domain.QuestionImpact, error)
	Submit(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID, policyVersion string) (domain.JobPosting, error)
	Resubmit(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID, policyVersion string) (domain.JobPosting, error)
	Withdraw(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.JobPosting, error)
	Delete(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) error
	UploadDocument(ctx context.Context, recruiterID uuid.UUID, role string, data []byte) (domain.Document, error)
	CreateDocumentUpload(ctx context.Context, recruiterID uuid.UUID, role string, input uploadgrant.TicketRequest) (uploadgrant.Ticket, error)
	CompleteDocumentUpload(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.Document, error)
	Document(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.DocumentLink, error)
}
type JobPostingExtractor interface {
	Suggest(ctx context.Context, role, raw string) (domain.Suggestion, error)
}
type JobPostingDraftChecker interface {
	Check(ctx context.Context, role string, draft domain.Draft, language string) (domain.DraftCheck, error)
}
type JobPostingHandler struct {
	service    JobPostingService
	extraction JobPostingExtractor
	drafts     JobPostingDraftChecker
}

func NewJobPostingHandler(service JobPostingService, extraction JobPostingExtractor, drafts JobPostingDraftChecker) *JobPostingHandler {
	return &JobPostingHandler{service: service, extraction: extraction, drafts: drafts}
}

// ExtractJobPostingRequest carries the JD text to read requirements from.
type ExtractJobPostingRequest struct {
	RawText *string `json:"raw_text" binding:"required"`
}

// CheckJobPostingDraftRequest carries what the Recruiter filled in, before it is saved.
type CheckJobPostingDraftRequest struct {
	Title          string                      `json:"title" binding:"required"`
	SeniorityLevel string                      `json:"seniority_level" binding:"required"`
	Requirements   []domain.PostingRequirement `json:"requirements" binding:"required"`
	RefinementNote string                      `json:"refinement_note"`
	Location       *string                     `json:"location"`
	EmploymentType *string                     `json:"employment_type"`
	SalaryMin      *int32                      `json:"salary_min"`
	SalaryMax      *int32                      `json:"salary_max"`
	SalaryCurrency string                      `json:"salary_currency" enums:"USD"`
	RawText        string                      `json:"raw_text" binding:"required"`
}

func (r CheckJobPostingDraftRequest) draft() domain.Draft {
	return domain.Draft{
		Title: r.Title, SeniorityLevel: domain.Level(r.SeniorityLevel), Requirements: r.Requirements,
		RefinementNote: r.RefinementNote, Location: r.Location, EmploymentType: r.EmploymentType,
		SalaryMin: r.SalaryMin, SalaryMax: r.SalaryMax, SalaryCurrency: r.SalaryCurrency, RawText: r.RawText,
	}
}

// CreateJobPostingRequest carries the Recruiter's JD, either an uploaded PDF (document_id) or typed text
// (raw_text), and the requirements they confirmed in review. Required fields are pointers so a missing field differs from a zero value. A missing
// salary field is refused by the service, which names every one that is missing.
type CreateJobPostingRequest struct {
	Title *string `json:"title" binding:"required"`
	// DocumentID is a PDF from POST /job-postings/document-uploads. Give it or RawText, not both.
	DocumentID *string `json:"document_id" format:"uuid"`
	// RawText is the JD typed or pasted by the Recruiter, 100 to 20,000 characters after normalization.
	RawText             *string                      `json:"raw_text"`
	SeniorityLevel      *string                      `json:"seniority_level" binding:"required" enums:"intern,junior,mid,senior,lead"`
	Requirements        *[]domain.PostingRequirement `json:"requirements" binding:"required"`
	RefinementNote      string                       `json:"refinement_note"`
	Location            *string                      `json:"location"`
	EmploymentType      *string                      `json:"employment_type"`
	SalaryMin           *int32                       `json:"salary_min" binding:"required"`
	SalaryMax           *int32                       `json:"salary_max" binding:"required"`
	SalaryCurrency      string                       `json:"salary_currency" enums:"USD"`
	InterviewDuration   *int32                       `json:"interview_duration"`
	TargetQuestionCount *int32                       `json:"target_question_count"`
	// InterviewWindowHours is how long an approved Candidate has to interview: 1 to 336, default 24.
	InterviewWindowHours *int32 `json:"interview_window_hours"`
	// EarlyStopRun: weak or off-focus core answers in a row that end an interview early. Omit or null for the
	// default (3), -1 to turn it off.
	EarlyStopRun     *int32     `json:"early_stop_run"`
	RequiredAvatarID *uuid.UUID `json:"required_avatar_id" binding:"required"`
	RequiredVoiceID  *uuid.UUID `json:"required_voice_id" binding:"required"`
	// RequirementsChecked is true when POST /job-postings/check-draft already read these requirement names, so
	// the save does not warn about them again.
	RequirementsChecked bool `json:"requirements_checked"`
}

// SubmitJobPostingRequest records that the Recruiter agrees to the Job Posting Policy.
type SubmitJobPostingRequest struct {
	// PolicyVersion is the version the Recruiter read and accepted; it must be the current one.
	PolicyVersion string `json:"policy_version" binding:"required" example:"1.0"`
}

// The JD text is up to 20,000 runes; escaped in JSON, a rune can take up to 12 bytes.
const jobPostingBodyLimit = 512 << 10

// jobPostingSubmitBodyLimit is plenty for a policy version.
const jobPostingSubmitBodyLimit = 1 << 10

// A JD PDF is up to 5 MB (the service checks it again); the rest covers the multipart framing.
const (
	maxJobPostingPDFBytes  = 5 << 20
	jobPostingPDFBodyLimit = maxJobPostingPDFBytes + 16<<10
)

func jobPostingUser(c *gin.Context) (uuid.UUID, string, bool) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return uuid.Nil, "", false
	}
	return user.ID, user.Role, true
}

func jobPostingID(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid job posting ID"))
		return uuid.Nil, false
	}
	return id, true
}

func jobPostingJSON(c *gin.Context, target any) bool {
	if c.ContentType() != "application/json" {
		response.Error(c, apperror.New(apperror.CodeValidation, "Content-Type must be application/json"))
		return false
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, jobPostingBodyLimit)
	decoder := json.NewDecoder(c.Request.Body)
	decoder.DisallowUnknownFields()
	var extra any
	if err := decoder.Decode(target); err != nil {
		var fieldErr *json.UnmarshalTypeError
		if errors.As(err, &fieldErr) && (fieldErr.Field == "salary_min" || fieldErr.Field == "salary_max") {
			response.Error(c, jobPostingSalaryError(fieldErr))
			return false
		}
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid request body"))
		return false
	}
	if decoder.Decode(&extra) != io.EOF {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid request body"))
		return false
	}
	return true
}

// jobPostingPolicyVersion reads the policy version a submission accepts. No body at all reads as no agreement,
// so the answer is JOB_POSTING_POLICY_NOT_ACCEPTED and not a complaint about the Content-Type.
func jobPostingPolicyVersion(c *gin.Context) (string, bool) {
	if c.Request.ContentLength == 0 {
		return "", true
	}
	var req SubmitJobPostingRequest
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, jobPostingSubmitBodyLimit)
	if !jobPostingJSON(c, &req) {
		return "", false
	}
	return req.PolicyVersion, true
}

func jobPostingSalaryError(err error) error {
	var typeErr *json.UnmarshalTypeError
	if errors.As(err, &typeErr) {
		if number, ok := strings.CutPrefix(typeErr.Value, "number "); ok {
			if _, err := strconv.ParseUint(number, 10, 31); errors.Is(err, strconv.ErrRange) {
				return apperror.New(apperror.CodeJobPostingSalaryLimit, "enter a salary up to 2,147,483,647")
			}
		}
	}
	return apperror.New(apperror.CodeJobPostingSalaryInvalid, "enter the salary as a whole number, 0 or more")
}

// Decode salary fields separately because the edit fields' custom JSON decoder does
// not report the containing field name on type errors.
func jobPostingEditJSON(c *gin.Context, patch *domain.Edit) bool {
	request := struct {
		*domain.Edit
		SalaryMin json.RawMessage `json:"salary_min"`
		SalaryMax json.RawMessage `json:"salary_max"`
	}{Edit: patch}
	if !jobPostingJSON(c, &request) {
		return false
	}
	for _, field := range []struct {
		raw    json.RawMessage
		target *domain.Int32Change
	}{
		{request.SalaryMin, &patch.SalaryMin},
		{request.SalaryMax, &patch.SalaryMax},
	} {
		if len(field.raw) != 0 {
			if err := json.Unmarshal(field.raw, field.target); err != nil {
				response.Error(c, jobPostingSalaryError(err))
				return false
			}
		}
	}
	return true
}

// jobPostingFilter reads the list filters. Each parameter may appear at most once.
func jobPostingFilter(c *gin.Context) (domain.ListFilter, bool) {
	filter := domain.ListFilter{Limit: 20}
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
	// status may repeat (?status=open&status=closed) to match any of them.
	for _, raw := range c.QueryArray("status") {
		status := domain.Status(raw)
		if !status.Valid() {
			return fail("invalid status filter")
		}
		filter.Statuses = append(filter.Statuses, status)
	}
	if raw, exists, once := single("sort"); exists {
		if !once || !domain.ValidSort(raw) {
			return fail("invalid sort")
		}
		filter.Sort = raw
	}
	if raw, exists, once := single("search"); exists {
		if !once {
			return fail("invalid search")
		}
		filter.Search = &raw
	}
	for _, param := range []struct {
		name  string
		value **bool
	}{
		{"funded", &filter.Funded}, {"review_submitted", &filter.ReviewSubmitted}, {"withdrawn", &filter.Withdrawn},
	} {
		if raw, exists, once := single(param.name); exists {
			if !once || (raw != "true" && raw != "false") {
				return fail("invalid " + param.name)
			}
			value := raw == "true"
			*param.value = &value
		}
	}
	return filter, true
}

// Create godoc
// @Summary Create a Job Posting
// @Description Recruiter only. Stores the JD, either the PDF uploaded through POST /job-postings/document-uploads (document_id, read again on the server) or text the Recruiter typed or pasted (raw_text, 100 to 20,000 characters after normalization; JD_TOO_SHORT, JD_TOO_LONG), never both, with the requirements confirmed in review. The posting is created pending but not yet submitted: generate its question bank, then submit it for Admin approval. The interviewer avatar must be one of the Recruiter's own avatars and the voice must be active. salary_min and salary_max (in USD) are required. Trusted Origin required. Unknown fields reject the whole request. Requirement names and the refinement note are checked before anything is saved: 400 JOB_POSTING_INPUT_INVALID, with error.details {field, index (a requirement's position), reason}, when a name is shorter than 2 characters (C and R excepted), has no letter, is one repeated character, or is a link, e-mail address or phone number, or when a name or the note looks like a prompt injection. After a successful save, new requirement names that do not look like a real skill, technology, tool or domain come back in data.input_warnings.unrecognized_requirements; the save still succeeds, nothing is stored, and the check is skipped (no warning) when it is off, the AI provider is not configured, or it fails or times out. Up to 5 excerpts of the JD or the location that look like contact details (Job Posting Policy rule JP-10) come back the same way in data.input_warnings.contact_details; this check needs no AI provider.
// @Tags job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param request body CreateJobPostingRequest true "Job Posting"
// @Success 201 {object} response.Envelope{data=domain.JobPosting}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings [post]
func (h *JobPostingHandler) Create(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	var req CreateJobPostingRequest
	if !jobPostingJSON(c, &req) {
		return
	}
	if req.Title == nil || req.SeniorityLevel == nil || req.Requirements == nil ||
		req.RequiredAvatarID == nil || req.RequiredVoiceID == nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid request body"))
		return
	}
	// The PDF is read again on the server, which can outlast the default write timeout.
	if !roleWriteDeadline(c, 45*time.Second) {
		return
	}
	result, err := h.service.Create(c.Request.Context(), userID, role, domain.CreateInput{
		Title: *req.Title, DocumentID: deref(req.DocumentID), RawText: deref(req.RawText), SeniorityLevel: domain.Level(*req.SeniorityLevel),
		Requirements: *req.Requirements, RefinementNote: req.RefinementNote, Location: req.Location, EmploymentType: req.EmploymentType,
		SalaryMin: req.SalaryMin, SalaryMax: req.SalaryMax, SalaryCurrency: req.SalaryCurrency, InterviewDuration: req.InterviewDuration,
		InterviewWindowHours: req.InterviewWindowHours,
		TargetQuestionCount:  req.TargetQuestionCount, EarlyStopRun: req.EarlyStopRun,
		RequiredAvatarID: *req.RequiredAvatarID, RequiredVoiceID: *req.RequiredVoiceID,
		RequirementsChecked: req.RequirementsChecked,
	})
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, result)
}

// Extract godoc
// @Summary Suggest requirements from JD text
// @Description Recruiter only. AI extraction reads the JD text and suggests a title, seniority and requirements for the Recruiter to review before creating the posting. Nothing is stored. seniority_level is null when the JD does not say. Trusted Origin required.
// @Tags job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param request body ExtractJobPostingRequest true "JD text"
// @Success 200 {object} response.Envelope{data=domain.Suggestion}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 502 {object} response.Envelope
// @Router /job-postings/extract [post]
func (h *JobPostingHandler) Extract(c *gin.Context) {
	_, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	var req ExtractJobPostingRequest
	if !jobPostingJSON(c, &req) {
		return
	}
	if req.RawText == nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid request body"))
		return
	}
	// Extraction can outlast the server's default write timeout; give it the same deadline as
	// Role Profile analysis, which runs the same pipeline.
	if !roleWriteDeadline(c, 75*time.Second) {
		return
	}
	result, err := h.extraction.Suggest(c.Request.Context(), role, *req.RawText)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// CheckDraft godoc
// @Summary Check a Job Posting with AI before saving it
// @Description Recruiter only. AI reads the unsaved posting and lists what would make poor interview questions or what an Admin would reject: a requirement that is no skill or does not fit the job, a seniority the JD contradicts, an unsuitable note, and a salary, location or employment type that differs from the JD. An empty list means nothing was found. It only advises: nothing is stored or blocked, and a posting can be saved without it. 503 DRAFT_CHECK_UNAVAILABLE when the AI is not configured, fails or takes longer than 20 seconds. Input that a save would refuse is refused with the same errors. Trusted Origin required.
// @Tags job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param language query string false "Language of the reasons and suggestions" Enums(en, vi) default(en)
// @Param request body CheckJobPostingDraftRequest true "Unsaved Job Posting"
// @Success 200 {object} response.Envelope{data=domain.DraftCheck}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 429 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/check-draft [post]
func (h *JobPostingHandler) CheckDraft(c *gin.Context) {
	_, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	language, ok := moderationLanguage(c)
	if !ok {
		return
	}
	var req CheckJobPostingDraftRequest
	if !jobPostingJSON(c, &req) {
		return
	}
	if !roleWriteDeadline(c, domain.DraftCheckTimeout+10*time.Second) {
		return
	}
	result, err := h.drafts.Check(c.Request.Context(), role, req.draft(), language)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// QuestionImpact godoc
// @Summary Check what an unsaved edit means for a Job Posting's questions
// @Description Recruiter only. AI compares the saved posting with the edit and lists the changes that matter for the interview questions (profession, business domain, seniority, main technologies, main duties, focus of the note) and the questions that no longer fit. Contact details, salary, location and wording never count. Both lists are empty when the questions still fit; an edit that changes none of the questions' inputs is answered without the AI. Nothing is stored and nothing is blocked: PATCH /job-postings/{id} with keep_questions keeps the questions, remove_question_ids drops some of them, and without either such an edit deletes them all. 503 DRAFT_CHECK_UNAVAILABLE when the AI is off, fails or takes more than 20 seconds. Trusted Origin required.
// @Tags job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job Posting ID" format(uuid)
// @Param language query string false "Language of the reasons" Enums(en, vi) default(en)
// @Param request body CheckJobPostingDraftRequest true "The posting as edited, not saved"
// @Success 200 {object} response.Envelope{data=domain.QuestionImpact}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 429 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id}/question-impact [post]
func (h *JobPostingHandler) QuestionImpact(c *gin.Context) {
	recruiterID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	id, ok := jobPostingID(c)
	if !ok {
		return
	}
	language, ok := moderationLanguage(c)
	if !ok {
		return
	}
	var req CheckJobPostingDraftRequest
	if !jobPostingJSON(c, &req) {
		return
	}
	if !roleWriteDeadline(c, domain.DraftCheckTimeout+10*time.Second) {
		return
	}
	result, err := h.service.QuestionImpact(c.Request.Context(), recruiterID, role, id, req.draft(), language)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// List godoc
// @Summary List your Job Postings
// @Description Recruiter only. Most recently updated first unless sort says otherwise. Filter by status and search the title.
// @Tags job-postings
// @Produce json
// @Security SessionCookie
// @Param limit query int false "Page size (1-100)" default(20)
// @Param offset query int false "Items to skip" default(0)
// @Param status query []string false "Status filter; repeat to match any of several" collectionFormat(multi) Enums(pending, open, intake_closed, closed, rejected)
// @Param search query string false "Case-insensitive title search"
// @Param funded query boolean false "Filter by funded interview capacity"
// @Param review_submitted query boolean false "Filter by explicit review submission"
// @Param withdrawn query boolean false "Filter by drafts withdrawn from admin review"
// @Param sort query string false "Order" Enums(updated_desc, updated_asc, created_desc, created_asc, title_asc, title_desc) default(updated_desc)
// @Success 200 {object} response.Envelope{data=response.Page[domain.Summary]}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings [get]
func (h *JobPostingHandler) List(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	filter, ok := jobPostingFilter(c)
	if !ok {
		return
	}
	items, total, err := h.service.List(c.Request.Context(), userID, role, filter)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, response.Page[domain.Summary]{
		Items:      items,
		Pagination: response.Pagination{Limit: filter.Limit, Offset: filter.Offset, Total: total},
	})
}

// Quota godoc
// @Summary How many active Job Postings you hold against your limit
// @Description Recruiter only. Postings that are not closed count as active; creating one at the limit is refused with 409 JOB_POSTING_LIMIT_REACHED.
// @Tags job-postings
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=domain.Quota}
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /job-postings/quota [get]
func (h *JobPostingHandler) Quota(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	quota, err := h.service.Quota(c.Request.Context(), userID, role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, quota)
}

// Get godoc
// @Summary Get your Job Posting
// @Description Recruiter only. Includes the JD text, confirmed requirements and whether the question bank exists. Another Recruiter's posting is not found.
// @Tags job-postings
// @Produce json
// @Security SessionCookie
// @Param id path string true "Job Posting ID" format(uuid)
// @Success 200 {object} response.Envelope{data=domain.JobPosting}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id} [get]
func (h *JobPostingHandler) Get(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	id, ok := jobPostingID(c)
	if !ok {
		return
	}
	result, err := h.service.Get(c.Request.Context(), userID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// Update godoc
// @Summary Edit your pending or rejected Job Posting
// @Description Recruiter only, while the posting is pending or rejected. Absent fields are unchanged; optional details may be cleared with null; unchanged values may be resent. document_id (a new PDF from POST /job-postings/document-uploads) or raw_text (a typed JD, which replaces the PDF) can change only on a rejected posting, and one edit gives at most one of them. Changing seniority, requirements or the JD while pending is refused once the question bank exists; on a rejected posting it clears the bank, unless keep_questions is true: then the questions stay, except those in remove_question_ids (POST /job-postings/{id}/question-impact suggests which). Saving does not resubmit. Requirement names and the refinement note are checked before anything is saved: 400 JOB_POSTING_INPUT_INVALID, with error.details {field, index (a requirement's position), reason}, when a name is shorter than 2 characters (C and R excepted), has no letter, is one repeated character, or is a link, e-mail address or phone number, or when a name or the note looks like a prompt injection. After a successful save, new requirement names that do not look like a real skill, technology, tool or domain come back in data.input_warnings.unrecognized_requirements; the save still succeeds, nothing is stored, and the check is skipped (no warning) when it is off, the AI provider is not configured, or it fails or times out. Only names the posting did not have before are checked for warnings. data.input_warnings.contact_details lists up to 5 excerpts that look like contact details (Job Posting Policy rule JP-10) after an edit that changes the JD or the location. salary_min and salary_max (in USD) can change but not be null. Trusted Origin required.
// @Tags job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job Posting ID" format(uuid)
// @Param request body domain.Edit true "Fields to change"
// @Success 200 {object} response.Envelope{data=domain.JobPosting}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id} [patch]
func (h *JobPostingHandler) Update(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	id, ok := jobPostingID(c)
	if !ok {
		return
	}
	var patch domain.Edit
	if !jobPostingEditJSON(c, &patch) {
		return
	}
	// A new PDF is read again on the server, which can outlast the default write timeout.
	if !roleWriteDeadline(c, 45*time.Second) {
		return
	}
	result, err := h.service.Update(c.Request.Context(), userID, role, id, patch)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// Submit godoc
// @Summary Submit your prepared Job Posting for Admin review
// @Description Recruiter only. Puts a pending posting in the Admin review queue. The body names the version of the Job Posting Policy the Recruiter accepts, which is stored with the submission: 409 JOB_POSTING_POLICY_NOT_ACCEPTED when it is missing or not the current version. A posting without a salary range is refused with 400 VALIDATION_ERROR naming the missing fields. Needs a non-empty question bank in which every question has an active rubric you may use and a valid expected answer (409 GRADING_CONFIG_INCOMPLETE otherwise; GET /job-postings/{id}/questions lists what is missing), and whose questions can together cover every active evaluation metric within the interview question limit (409 METRIC_COVERAGE_INCOMPLETE otherwise; the same bank response names the missing metrics). Generating the bank never submits on its own, and changing a question afterwards withdraws the submission. Repeating it changes nothing; a rejected posting uses resubmit. Trusted Origin required.
// @Tags job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job Posting ID" format(uuid)
// @Param request body SubmitJobPostingRequest true "The accepted policy version"
// @Success 200 {object} response.Envelope{data=domain.JobPosting}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id}/submit [post]
func (h *JobPostingHandler) Submit(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	id, ok := jobPostingID(c)
	if !ok {
		return
	}
	version, ok := jobPostingPolicyVersion(c)
	if !ok {
		return
	}
	result, err := h.service.Submit(c.Request.Context(), userID, role, id, version)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// Withdraw godoc
// @Summary Withdraw your Job Posting from Admin review
// @Description Recruiter only. Takes a posting out of the Admin queue so it can be edited and submitted again. Repeating it changes nothing; a posting that is not pending returns 409. Trusted Origin required.
// @Tags job-postings
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job Posting ID" format(uuid)
// @Success 200 {object} response.Envelope{data=domain.JobPosting}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /job-postings/{id}/withdraw [post]
func (h *JobPostingHandler) Withdraw(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	id, ok := jobPostingID(c)
	if !ok {
		return
	}
	result, err := h.service.Withdraw(c.Request.Context(), userID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// Resubmit godoc
// @Summary Send your rejected Job Posting for review again
// @Description Recruiter only. Moves a rejected posting back to pending review and clears the rejection reason and the policy rules it cites. The body names the version of the Job Posting Policy the Recruiter accepts, as in submit: 409 JOB_POSTING_POLICY_NOT_ACCEPTED when it is missing or not the current version. A posting without a salary range is refused with 400 VALIDATION_ERROR naming the missing fields. Needs a non-empty question bank whose questions all have an active rubric and a valid expected answer (409 GRADING_CONFIG_INCOMPLETE otherwise) and a bank that covers every active evaluation metric (409 METRIC_COVERAGE_INCOMPLETE otherwise). Repeating it once the posting is pending review changes nothing; open or closed postings return 409. Trusted Origin required.
// @Tags job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job Posting ID" format(uuid)
// @Param request body SubmitJobPostingRequest true "The accepted policy version"
// @Success 200 {object} response.Envelope{data=domain.JobPosting}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Router /job-postings/{id}/resubmit [post]
func (h *JobPostingHandler) Resubmit(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	id, ok := jobPostingID(c)
	if !ok {
		return
	}
	version, ok := jobPostingPolicyVersion(c)
	if !ok {
		return
	}
	result, err := h.service.Resubmit(c.Request.Context(), userID, role, id, version)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// Delete godoc
// @Summary Delete your Job Posting that never opened
// @Description Recruiter only. Permanently deletes a pending (draft or waiting for review) or rejected posting with its Job Description, question bank and evaluation weights, freeing its place in the active posting limit. A posting that was approved returns 409. Trusted Origin required.
// @Tags job-postings
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job Posting ID" format(uuid)
// @Success 200 {object} response.Envelope
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /job-postings/{id} [delete]
func (h *JobPostingHandler) Delete(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	id, ok := jobPostingID(c)
	if !ok {
		return
	}
	if err := h.service.Delete(c.Request.Context(), userID, role, id); err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"id": id})
}

// UploadDocument godoc
// @Summary Upload a JD PDF (deprecated: use the presigned document upload)
// @Description Deprecated: kept for clients already in the field; new clients use POST /job-postings/document-uploads. Recruiter only. Stores the PDF (up to 5 MB, with selectable text) and returns its document_id, the text read from it and contact_details: up to 5 excerpts of that text that look like contact details (Job Posting Policy rule JP-10), a warning only. Pass document_id to POST /job-postings, or to PATCH /job-postings/{id} on a rejected posting; pass raw_text to POST /job-postings/extract for suggestions. Trusted Origin required.
// @Tags job-postings
// @Accept multipart/form-data
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param file formData file true "JD PDF"
// @Success 201 {object} response.Envelope{data=domain.Document}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 413 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Failure 503 {object} response.Envelope
// @Deprecated
// @Router /job-postings/documents [post]
func (h *JobPostingHandler) UploadDocument(c *gin.Context) {
	recruiterID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	if !roleWriteDeadline(c, 60*time.Second) {
		return
	}
	data, ok := jobPostingPDF(c)
	if !ok {
		return
	}
	result, err := h.service.UploadDocument(c.Request.Context(), recruiterID, role, data)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, result)
}

// CreateDocumentUpload godoc
// @Summary Start a JD PDF upload
// @Description Recruiter only. Declare the PDF (application/pdf, up to 5 MB) and get a presigned PUT bound to that type and size, valid for 5 minutes. PUT the file, then call POST /job-postings/document-uploads/{uploadId}/complete. Errors: PDF_TOO_LARGE, INVALID_PDF (not a PDF, or empty). Trusted Origin required.
// @Tags job-postings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param body body UploadTicketRequest true "The PDF to upload"
// @Success 201 {object} response.Envelope{data=UploadTicket}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /job-postings/document-uploads [post]
func (h *JobPostingHandler) CreateDocumentUpload(c *gin.Context) {
	recruiterID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	input, ok := uploadTicketRequest(c)
	if !ok {
		return
	}
	ticket, err := h.service.CreateDocumentUpload(c.Request.Context(), recruiterID, role, input)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, uploadTicketView(ticket))
}

// CompleteDocumentUpload godoc
// @Summary Finish a JD PDF upload
// @Description Recruiter only. Reads the uploaded PDF back, checks it (type, size, selectable text) and stores it. Returns the same document_id, raw_text and contact_details as POST /job-postings/documents. Errors: INVALID_PDF (not uploaded yet, not yours, used, expired or not a readable PDF), PDF_TOO_LARGE, JD_TOO_SHORT, JD_TOO_LONG. Trusted Origin required.
// @Tags job-postings
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param uploadId path string true "Upload ID" format(uuid)
// @Success 201 {object} response.Envelope{data=domain.Document}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /job-postings/document-uploads/{uploadId}/complete [post]
func (h *JobPostingHandler) CompleteDocumentUpload(c *gin.Context) {
	recruiterID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	// The role is refused before the path is read, so a non-Recruiter learns nothing about upload ids.
	if role != "recruiter" {
		response.Error(c, apperror.New(apperror.CodeForbidden, "only recruiters can manage job postings"))
		return
	}
	id, ok := uploadID(c)
	if !ok {
		return
	}
	if !roleWriteDeadline(c, 60*time.Second) {
		return
	}
	result, err := h.service.CompleteDocumentUpload(c.Request.Context(), recruiterID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, result)
}

// jobPostingPDF reads the single "file" part of a multipart body, up to the PDF size limit.
func jobPostingPDF(c *gin.Context) ([]byte, bool) {
	fail := func(code apperror.Code, msg string) ([]byte, bool) {
		response.Error(c, apperror.New(code, msg))
		return nil, false
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, jobPostingPDFBodyLimit)
	reader, err := c.Request.MultipartReader()
	if err != nil {
		return fail(apperror.CodeValidation, "a multipart body with one PDF file is required")
	}
	var data []byte
	for {
		part, err := reader.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return fail(apperror.CodePDFTooLarge, "Choose a PDF up to 5 MB.")
		}
		if err != nil || part.FormName() != "file" || data != nil {
			return fail(apperror.CodeValidation, "a multipart body with one PDF file is required")
		}
		data, err = io.ReadAll(io.LimitReader(part, maxJobPostingPDFBytes+1))
		_ = part.Close()
		if errors.As(err, &tooLarge) || int64(len(data)) > maxJobPostingPDFBytes {
			return fail(apperror.CodePDFTooLarge, "Choose a PDF up to 5 MB.")
		}
		if err != nil || len(data) == 0 {
			return fail(apperror.CodeInvalidPDF, "Choose a valid PDF up to 5 MB.")
		}
	}
	if data == nil {
		return fail(apperror.CodeValidation, "a multipart body with one PDF file is required")
	}
	return data, true
}

// Document godoc
// @Summary Open your Job Posting's JD PDF
// @Description Recruiter only. Returns a link to the PDF that expires after a few minutes. A posting created before PDF upload has none (404).
// @Tags job-postings
// @Produce json
// @Security SessionCookie
// @Param id path string true "Job Posting ID" format(uuid)
// @Success 200 {object} response.Envelope{data=domain.DocumentLink}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /job-postings/{id}/document [get]
func (h *JobPostingHandler) Document(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	id, ok := jobPostingID(c)
	if !ok {
		return
	}
	result, err := h.service.Document(c.Request.Context(), userID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}
