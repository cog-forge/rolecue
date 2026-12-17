package handler

import (
	"context"
	"errors"
	"io"
	"net/http"
	"path"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	knowledgeservice "github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// KnowledgeService is the Recruiter's document library behind reverse questions (KAN-416).
type KnowledgeService interface {
	Upload(ctx context.Context, recruiterID uuid.UUID, role string, in knowledgeservice.Upload) (domain.Document, error)
	CreateUpload(ctx context.Context, recruiterID uuid.UUID, role string, input uploadgrant.TicketRequest) (uploadgrant.Ticket, error)
	UploadStaged(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID, in knowledgeservice.Upload) (domain.Document, error)
	List(ctx context.Context, recruiterID uuid.UUID, role string) ([]domain.Document, error)
	Passages(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) ([]domain.Passage, error)
	Approve(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.Document, error)
	Retry(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.Document, error)
	Delete(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) error
	SetPostingDocuments(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, ids []uuid.UUID) ([]domain.Document, error)
	PostingDocuments(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID) ([]domain.Document, error)
	Preview(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, question string) (knowledgeservice.Preview, error)
	CandidateQuestions(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) ([]domain.CandidateQuestion, error)
}

type KnowledgeHandler struct{ service KnowledgeService }

// KnowledgeDocumentDoc documents the JSON of a library document (domain.Document) for Swagger only: the domain
// package shares type names with the job posting domain, which Swagger cannot tell apart.
type KnowledgeDocumentDoc struct {
	ID            string `json:"id" format:"uuid"`
	Title         string `json:"title"`
	FileName      string `json:"file_name"`
	MimeType      string `json:"mime_type"`
	SizeBytes     int64  `json:"size_bytes"`
	Status        string `json:"status" enums:"processing,review,active,failed"`
	FailureReason string `json:"failure_reason,omitempty" enums:"scanned,empty,too_large,unsupported,provider_error"`
	ReplacesID    string `json:"replaces_id,omitempty" format:"uuid"`
	PassageCount  int    `json:"passage_count"`
	PostingCount  int    `json:"posting_count"`
	CreatedAt     string `json:"created_at" format:"date-time"`
	UpdatedAt     string `json:"updated_at" format:"date-time"`
}

// KnowledgePassageDoc documents the JSON of a passage (domain.Passage) for Swagger only.
type KnowledgePassageDoc struct {
	ID           string `json:"id" format:"uuid"`
	Ordinal      int    `json:"ordinal"`
	SectionTitle string `json:"section_title"`
	Content      string `json:"content"`
}

func NewKnowledgeHandler(service KnowledgeService) *KnowledgeHandler {
	return &KnowledgeHandler{service: service}
}

// knowledgeBodyLimit leaves room for the multipart framing and the form fields around a 5 MB file.
const knowledgeBodyLimit = domain.MaxBytes + 256<<10

// knowledgeMimeTypes maps the accepted file extensions to their type; the browser's own type is not trusted.
var knowledgeMimeTypes = map[string]string{
	".pdf":      domain.MimePDF,
	".docx":     domain.MimeDOCX,
	".md":       domain.MimeMarkdown,
	".markdown": domain.MimeMarkdown,
	".txt":      domain.MimeText,
}

// Upload godoc
// @Summary Upload a document to the Recruiter's interview library
// @Description Recruiter only. Send JSON {upload_id, file_name, title, replaces} after a presigned upload (POST /knowledge-documents/uploads), or, deprecated, multipart with one file (PDF with selectable text, DOCX, Markdown or text, up to 5 MB), an optional title and an optional replaces (the id of a document this one is a new version of). The document starts in processing; the server extracts, splits and embeds it in the background, then it waits in review until the Recruiter approves it. At most 50 documents (KNOWLEDGE_LIMIT_REACHED); a new version does not count. Trusted Origin required.
// @Tags knowledge
// @Accept json,multipart/form-data
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param body body KnowledgeUploadRequest false "The presigned upload to add"
// @Param file formData file false "Deprecated: the document"
// @Param title formData string false "Title, default the file name"
// @Param replaces formData string false "Document id this file replaces" format(uuid)
// @Success 201 {object} response.Envelope{data=KnowledgeDocumentDoc}
// @Failure 400 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 413 {object} response.Envelope
// @Failure 415 {object} response.Envelope
// @Router /knowledge-documents [post]
func (h *KnowledgeHandler) Upload(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	if c.ContentType() == "application/json" {
		h.uploadStaged(c, userID, role)
		return
	}
	in, ok := knowledgeUpload(c)
	if !ok {
		return
	}
	doc, err := h.service.Upload(c.Request.Context(), userID, role, in)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, doc)
}

// KnowledgeUploadRequest adds a presigned upload to the library. file_name decides the type, which must be
// the type the file was uploaded as.
type KnowledgeUploadRequest struct {
	UploadID uuid.UUID  `json:"upload_id"`
	FileName string     `json:"file_name"`
	Title    string     `json:"title"`
	Replaces *uuid.UUID `json:"replaces"`
}

// KnowledgeUploadTicketRequest declares a document to upload; the file name decides its type.
type KnowledgeUploadTicketRequest struct {
	FileName  string `json:"file_name" example:"handbook.pdf"`
	SizeBytes int64  `json:"size_bytes" example:"204800"`
}

func knowledgeMime(fileName string) (string, bool) {
	mime, ok := knowledgeMimeTypes[strings.ToLower(path.Ext(fileName))]
	return mime, ok
}

func (h *KnowledgeHandler) uploadStaged(c *gin.Context, userID uuid.UUID, role string) {
	var body KnowledgeUploadRequest
	if !strictJSON(c, &body) {
		return
	}
	mime, ok := knowledgeMime(body.FileName)
	if !ok {
		response.Error(c, domain.ErrUnsupportedType)
		return
	}
	in := knowledgeservice.Upload{Title: body.Title, FileName: body.FileName, MimeType: mime, Replaces: body.Replaces}
	doc, err := h.service.UploadStaged(c.Request.Context(), userID, role, body.UploadID, in)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, doc)
}

// CreateUpload godoc
// @Summary Start a document upload
// @Description Recruiter only. Declare the file (PDF, DOCX, Markdown or text by its extension, up to 5 MB) and get a presigned PUT bound to its type and size, valid for 5 minutes. PUT the file with the returned headers, then add it with POST /knowledge-documents and {"upload_id": ...}. Errors: KNOWLEDGE_FILE_TOO_LARGE, KNOWLEDGE_UNSUPPORTED_TYPE, VALIDATION_ERROR (empty). Trusted Origin required.
// @Tags knowledge
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param body body KnowledgeUploadTicketRequest true "The document to upload"
// @Success 201 {object} response.Envelope{data=UploadTicket}
// @Failure 400 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 413 {object} response.Envelope
// @Failure 415 {object} response.Envelope
// @Router /knowledge-documents/uploads [post]
func (h *KnowledgeHandler) CreateUpload(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	var body KnowledgeUploadTicketRequest
	if !strictJSON(c, &body) {
		return
	}
	mime, ok := knowledgeMime(body.FileName)
	if !ok {
		response.Error(c, domain.ErrUnsupportedType)
		return
	}
	ticket, err := h.service.CreateUpload(c.Request.Context(), userID, role, uploadgrant.TicketRequest{ContentType: mime, SizeBytes: body.SizeBytes})
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, uploadTicketView(ticket))
}

func knowledgeUpload(c *gin.Context) (knowledgeservice.Upload, bool) {
	fail := func(err error) (knowledgeservice.Upload, bool) {
		response.Error(c, err)
		return knowledgeservice.Upload{}, false
	}
	invalid := apperror.New(apperror.CodeValidation, "a multipart body with one file is required")
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, knowledgeBodyLimit)
	reader, err := c.Request.MultipartReader()
	if err != nil {
		return fail(invalid)
	}
	var in knowledgeservice.Upload
	seenFile := false
	for {
		part, err := reader.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return fail(domain.ErrFileTooLarge)
		}
		if err != nil {
			return fail(invalid)
		}
		switch part.FormName() {
		case "file":
			if seenFile {
				return fail(invalid)
			}
			seenFile = true
			in.FileName = part.FileName()
			mime, ok := knowledgeMime(in.FileName)
			if !ok {
				return fail(domain.ErrUnsupportedType)
			}
			in.MimeType = mime
			data, err := io.ReadAll(io.LimitReader(part, domain.MaxBytes+1))
			if errors.As(err, &tooLarge) || int64(len(data)) > domain.MaxBytes {
				return fail(domain.ErrFileTooLarge)
			}
			if err != nil {
				return fail(invalid)
			}
			in.Data = data
		case "title", "replaces":
			value, err := io.ReadAll(io.LimitReader(part, 2048))
			if err != nil {
				return fail(invalid)
			}
			if part.FormName() == "title" {
				in.Title = string(value)
				continue
			}
			if v := strings.TrimSpace(string(value)); v != "" {
				id, err := uuid.Parse(v)
				if err != nil {
					return fail(apperror.New(apperror.CodeValidation, "replaces must be a document id"))
				}
				in.Replaces = &id
			}
		default:
			return fail(invalid)
		}
	}
	if !seenFile {
		return fail(invalid)
	}
	return in, true
}

// List godoc
// @Summary List the Recruiter's interview documents
// @Description Recruiter only, newest first, with their status, passage count and how many postings use them.
// @Tags knowledge
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=[]KnowledgeDocumentDoc}
// @Failure 403 {object} response.Envelope
// @Router /knowledge-documents [get]
func (h *KnowledgeHandler) List(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	docs, err := h.service.List(c.Request.Context(), userID, role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, docs)
}

// Passages godoc
// @Summary Read the passages extracted from a document
// @Description Recruiter only, own documents: what the interviewer may answer from, for review before approval.
// @Tags knowledge
// @Produce json
// @Security SessionCookie
// @Param documentId path string true "Document ID" format(uuid)
// @Success 200 {object} response.Envelope{data=[]KnowledgePassageDoc}
// @Failure 404 {object} response.Envelope
// @Router /knowledge-documents/{documentId}/passages [get]
func (h *KnowledgeHandler) Passages(c *gin.Context) {
	h.withDocument(c, func(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID) (any, error) {
		return h.service.Passages(ctx, userID, role, id)
	}, false)
}

// Approve godoc
// @Summary Use a reviewed document for interviews
// @Description Recruiter only, own documents in review (KNOWLEDGE_INVALID_STATE otherwise). This is the approval: nobody else reviews documents. A new version takes over the postings of the one it replaces. Trusted Origin required.
// @Tags knowledge
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param documentId path string true "Document ID" format(uuid)
// @Success 200 {object} response.Envelope{data=KnowledgeDocumentDoc}
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Router /knowledge-documents/{documentId}/approve [post]
func (h *KnowledgeHandler) Approve(c *gin.Context) {
	h.withDocument(c, func(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID) (any, error) {
		return h.service.Approve(ctx, userID, role, id)
	}, false)
}

// Retry godoc
// @Summary Process a document again after a provider failure
// @Description Recruiter only, own documents that failed with provider_error. Trusted Origin required.
// @Tags knowledge
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param documentId path string true "Document ID" format(uuid)
// @Success 200 {object} response.Envelope{data=KnowledgeDocumentDoc}
// @Failure 404 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Router /knowledge-documents/{documentId}/retry [post]
func (h *KnowledgeHandler) Retry(c *gin.Context) {
	h.withDocument(c, func(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID) (any, error) {
		return h.service.Retry(ctx, userID, role, id)
	}, false)
}

// Delete godoc
// @Summary Delete a document
// @Description Recruiter only, own documents. Its passages go and every posting stops using it; replies already given in past interviews stay. Trusted Origin required.
// @Tags knowledge
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param documentId path string true "Document ID" format(uuid)
// @Success 200 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Router /knowledge-documents/{documentId} [delete]
func (h *KnowledgeHandler) Delete(c *gin.Context) {
	h.withDocument(c, func(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID) (any, error) {
		return gin.H{"deleted": true}, h.service.Delete(ctx, userID, role, id)
	}, false)
}

func (h *KnowledgeHandler) withDocument(c *gin.Context, run func(context.Context, uuid.UUID, string, uuid.UUID) (any, error), created bool) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	id, err := uuid.Parse(c.Param("documentId"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid document ID"))
		return
	}
	data, err := run(c.Request.Context(), userID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	if created {
		response.Created(c, data)
		return
	}
	response.OK(c, data)
}

// PostingDocuments godoc
// @Summary List the documents a posting answers reverse questions from
// @Description Recruiter only, own postings (JOB_POSTING_NOT_FOUND otherwise).
// @Tags knowledge
// @Produce json
// @Security SessionCookie
// @Param id path string true "Job Posting ID" format(uuid)
// @Success 200 {object} response.Envelope{data=[]KnowledgeDocumentDoc}
// @Failure 404 {object} response.Envelope
// @Router /job-postings/{id}/knowledge-documents [get]
func (h *KnowledgeHandler) PostingDocuments(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	postingID, ok := jobPostingID(c)
	if !ok {
		return
	}
	docs, err := h.service.PostingDocuments(c.Request.Context(), userID, role, postingID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, docs)
}

type postingDocumentsRequest struct {
	DocumentIDs []string `json:"document_ids"`
}

// SetPostingDocuments godoc
// @Summary Choose the documents a posting answers reverse questions from
// @Description Recruiter only, own postings and own active documents (KNOWLEDGE_DOCUMENT_NOT_FOUND otherwise). Replaces the whole set; an empty list turns the reverse-question phase off for the posting. Trusted Origin required.
// @Tags knowledge
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job Posting ID" format(uuid)
// @Param body body postingDocumentsRequest true "Document ids"
// @Success 200 {object} response.Envelope{data=[]KnowledgeDocumentDoc}
// @Failure 400 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Router /job-postings/{id}/knowledge-documents [put]
func (h *KnowledgeHandler) SetPostingDocuments(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	postingID, ok := jobPostingID(c)
	if !ok {
		return
	}
	var req postingDocumentsRequest
	if !jobPostingJSON(c, &req) {
		return
	}
	if len(req.DocumentIDs) > domain.MaxDocuments {
		response.Error(c, apperror.New(apperror.CodeValidation, "a posting can use at most 50 documents"))
		return
	}
	ids := make([]uuid.UUID, 0, len(req.DocumentIDs))
	for _, raw := range req.DocumentIDs {
		id, err := uuid.Parse(raw)
		if err != nil {
			response.Error(c, apperror.New(apperror.CodeValidation, "document_ids must be document ids"))
			return
		}
		ids = append(ids, id)
	}
	docs, err := h.service.SetPostingDocuments(c.Request.Context(), userID, role, postingID, ids)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, docs)
}

type reversePreviewRequest struct {
	Question string `json:"question"`
}

// ReversePreviewCitation is a passage a previewed reply used.
type ReversePreviewCitation struct {
	DocumentTitle string `json:"document_title"`
	SectionTitle  string `json:"section_title"`
	Content       string `json:"content"`
}

// ReversePreview is what a Candidate would hear for the question.
type ReversePreview struct {
	Text        string                   `json:"text"`
	Source      string                   `json:"source"`
	FixedReason string                   `json:"fixed_reason,omitempty"`
	Citations   []ReversePreviewCitation `json:"citations"`
}

// Preview godoc
// @Summary Test what the interviewer would answer to a reverse question
// @Description Recruiter only, own postings. Runs the same pipeline as a recruitment session on the posting's selected documents and returns the reply, its source (grounded or fixed) and the passages it cited. Stores nothing; one model call is charged to the Recruiter's daily AI budget when retrieval finds relevant passages. Trusted Origin required.
// @Tags knowledge
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param id path string true "Job Posting ID" format(uuid)
// @Param body body reversePreviewRequest true "Question, 1 to 500 characters"
// @Success 200 {object} response.Envelope{data=ReversePreview}
// @Failure 400 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Router /job-postings/{id}/reverse-preview [post]
func (h *KnowledgeHandler) Preview(c *gin.Context) {
	userID, role, ok := jobPostingUser(c)
	if !ok {
		return
	}
	postingID, ok := jobPostingID(c)
	if !ok {
		return
	}
	var req reversePreviewRequest
	if !jobPostingJSON(c, &req) {
		return
	}
	preview, err := h.service.Preview(c.Request.Context(), userID, role, postingID, req.Question)
	if err != nil {
		response.Error(c, err)
		return
	}
	out := ReversePreview{Text: preview.Text, Source: preview.Source, FixedReason: preview.FixedReason, Citations: []ReversePreviewCitation{}}
	for _, p := range preview.Passages {
		out.Citations = append(out.Citations, ReversePreviewCitation{DocumentTitle: p.DocumentTitle, SectionTitle: p.SectionTitle, Content: p.Content})
	}
	response.OK(c, out)
}

// CandidateQuestionDoc documents one reverse question on the Recruiter's result (domain.CandidateQuestion).
type CandidateQuestionDoc struct {
	Question    string   `json:"question"`
	Reply       string   `json:"reply"`
	Source      string   `json:"source" enums:"grounded,general,fixed"`
	FixedReason string   `json:"fixed_reason,omitempty" enums:"redirect,low_relevance,not_answerable,invalid_output,provider_error,budget"`
	Documents   []string `json:"documents"`
}

// CandidateQuestions godoc
// @Summary Read the questions a Candidate asked at the end of the interview
// @Description Recruiter only, own postings (APPLICATION_NOT_FOUND otherwise). Each reverse question with the reply the interviewer gave, whether it came from the posting's documents (grounded, with the document titles) or was the fixed line, and why. Not scored: grading never reads these. Empty when the interview had no reverse-question phase. The Candidate's own routes never return them.
// @Tags knowledge
// @Produce json
// @Security SessionCookie
// @Param id path string true "Job Posting ID" format(uuid)
// @Param applicationId path string true "Application ID" format(uuid)
// @Success 200 {object} response.Envelope{data=[]CandidateQuestionDoc}
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Router /job-postings/{id}/applications/{applicationId}/reverse-questions [get]
func (h *KnowledgeHandler) CandidateQuestions(c *gin.Context) {
	userID, role, postingID, applicationID, ok := applicationTarget(c)
	if !ok {
		return
	}
	questions, err := h.service.CandidateQuestions(c.Request.Context(), userID, role, postingID, applicationID)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, questions)
}
