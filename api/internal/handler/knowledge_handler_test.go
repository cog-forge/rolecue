package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	knowledgeservice "github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type knowledgeSpy struct {
	upload    knowledgeservice.Upload
	role      string
	ids       []uuid.UUID
	question  string
	err       error
	uploads   int
	preview   knowledgeservice.Preview
	approveID uuid.UUID
	ticket    uploadgrant.TicketRequest
	staged    uuid.UUID
}

func (s *knowledgeSpy) Upload(_ context.Context, _ uuid.UUID, role string, in knowledgeservice.Upload) (domain.Document, error) {
	s.uploads++
	s.upload, s.role = in, role
	return domain.Document{ID: uuid.New(), Title: in.Title, Status: domain.StatusProcessing}, s.err
}
func (s *knowledgeSpy) CreateUpload(_ context.Context, _ uuid.UUID, role string, input uploadgrant.TicketRequest) (uploadgrant.Ticket, error) {
	s.role, s.ticket = role, input
	return uploadgrant.Ticket{UploadID: uuid.New()}, s.err
}
func (s *knowledgeSpy) UploadStaged(_ context.Context, _ uuid.UUID, role string, id uuid.UUID, in knowledgeservice.Upload) (domain.Document, error) {
	s.staged, s.upload, s.role = id, in, role
	return domain.Document{ID: uuid.New(), Title: in.Title, Status: domain.StatusProcessing}, s.err
}
func (s *knowledgeSpy) List(_ context.Context, _ uuid.UUID, role string) ([]domain.Document, error) {
	s.role = role
	return []domain.Document{}, s.err
}
func (s *knowledgeSpy) Passages(context.Context, uuid.UUID, string, uuid.UUID) ([]domain.Passage, error) {
	return []domain.Passage{}, s.err
}
func (s *knowledgeSpy) Approve(_ context.Context, _ uuid.UUID, _ string, id uuid.UUID) (domain.Document, error) {
	s.approveID = id
	return domain.Document{ID: id, Status: domain.StatusActive}, s.err
}
func (s *knowledgeSpy) Retry(context.Context, uuid.UUID, string, uuid.UUID) (domain.Document, error) {
	return domain.Document{}, s.err
}
func (s *knowledgeSpy) Delete(context.Context, uuid.UUID, string, uuid.UUID) error { return s.err }
func (s *knowledgeSpy) SetPostingDocuments(_ context.Context, _ uuid.UUID, _ string, _ uuid.UUID, ids []uuid.UUID) ([]domain.Document, error) {
	s.ids = ids
	return []domain.Document{}, s.err
}
func (s *knowledgeSpy) PostingDocuments(context.Context, uuid.UUID, string, uuid.UUID) ([]domain.Document, error) {
	return []domain.Document{}, s.err
}
func (s *knowledgeSpy) Preview(_ context.Context, _ uuid.UUID, _ string, _ uuid.UUID, q string) (knowledgeservice.Preview, error) {
	s.question = q
	return s.preview, s.err
}

func (s *knowledgeSpy) CandidateQuestions(context.Context, uuid.UUID, string, uuid.UUID, uuid.UUID) ([]domain.CandidateQuestion, error) {
	return []domain.CandidateQuestion{{Question: "Can I work remotely?", Reply: "Yes.", Source: "grounded", Documents: []string{"Handbook"}}}, s.err
}

func knowledgeRouter(user authdomain.User, svc KnowledgeService) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	auth := middleware.RequireAuth(onboardingSession{user}, config.CORSConfig{AllowOrigins: []string{"http://localhost:3000"}})
	h := NewKnowledgeHandler(svc)
	r.POST("/knowledge-documents", auth, h.Upload)
	r.POST("/knowledge-documents/uploads", auth, h.CreateUpload)
	r.GET("/knowledge-documents", auth, h.List)
	r.POST("/knowledge-documents/:documentId/approve", auth, h.Approve)
	r.PUT("/job-postings/:id/knowledge-documents", auth, h.SetPostingDocuments)
	r.POST("/job-postings/:id/reverse-preview", auth, h.Preview)
	r.GET("/job-postings/:id/applications/:applicationId/reverse-questions", auth, h.CandidateQuestions)
	return r
}

func multipartBody(t *testing.T, fileName string, data []byte, fields map[string]string) (*bytes.Buffer, string) {
	t.Helper()
	body := &bytes.Buffer{}
	w := multipart.NewWriter(body)
	for k, v := range fields {
		_ = w.WriteField(k, v)
	}
	part, err := w.CreateFormFile("file", fileName)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = part.Write(data)
	_ = w.Close()
	return body, w.FormDataContentType()
}

func send(r *gin.Engine, method, path string, body *bytes.Buffer, contentType string) *httptest.ResponseRecorder {
	if body == nil {
		body = &bytes.Buffer{}
	}
	req := httptest.NewRequest(method, path, body)
	req.Header.Set("Origin", "http://localhost:3000")
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

var recruiterUser = authdomain.User{ID: uuid.New(), Role: "recruiter"}

func TestKnowledgeUpload_MultipartReachesTheService(t *testing.T) {
	spy := &knowledgeSpy{}
	body, ct := multipartBody(t, "faq.md", []byte("# FAQ"), map[string]string{"title": "Hiring FAQ"})
	w := send(knowledgeRouter(recruiterUser, spy), http.MethodPost, "/knowledge-documents", body, ct)
	if w.Code != http.StatusCreated || spy.upload.MimeType != domain.MimeMarkdown || string(spy.upload.Data) != "# FAQ" ||
		spy.upload.Title != "Hiring FAQ" || spy.upload.FileName != "faq.md" || spy.role != "recruiter" {
		t.Fatalf("code %d, upload %+v", w.Code, spy.upload)
	}
}

func TestKnowledgeUpload_ReplacesMustBeAnID(t *testing.T) {
	spy := &knowledgeSpy{}
	old := uuid.New()
	body, ct := multipartBody(t, "faq.docx", []byte("PK"), map[string]string{"replaces": old.String()})
	if w := send(knowledgeRouter(recruiterUser, spy), http.MethodPost, "/knowledge-documents", body, ct); w.Code != http.StatusCreated ||
		spy.upload.Replaces == nil || *spy.upload.Replaces != old || spy.upload.MimeType != domain.MimeDOCX {
		t.Fatalf("code %d, upload %+v", w.Code, spy.upload)
	}
	body, ct = multipartBody(t, "faq.docx", []byte("PK"), map[string]string{"replaces": "nope"})
	if w := send(knowledgeRouter(recruiterUser, spy), http.MethodPost, "/knowledge-documents", body, ct); w.Code != http.StatusBadRequest {
		t.Fatalf("bad replaces: %d", w.Code)
	}
}

func TestKnowledgeUpload_UnsupportedAndTooLarge(t *testing.T) {
	spy := &knowledgeSpy{}
	body, ct := multipartBody(t, "photo.png", []byte("x"), nil)
	if w := send(knowledgeRouter(recruiterUser, spy), http.MethodPost, "/knowledge-documents", body, ct); w.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("png: %d", w.Code)
	}
	body, ct = multipartBody(t, "big.txt", bytes.Repeat([]byte("a"), int(domain.MaxBytes)+1), nil)
	if w := send(knowledgeRouter(recruiterUser, spy), http.MethodPost, "/knowledge-documents", body, ct); w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("over 5 MB: %d", w.Code)
	}
	if spy.uploads != 0 {
		t.Fatalf("service called %d times", spy.uploads)
	}
}

func TestKnowledge_ServiceErrorsMapToStatuses(t *testing.T) {
	for name, tc := range map[string]struct {
		err  error
		want int
	}{
		"candidate":    {domain.ErrForbidden, http.StatusForbidden},
		"at the limit": {domain.ErrLimitReached, http.StatusConflict},
		"foreign id":   {domain.ErrDocumentNotFound, http.StatusNotFound},
		"wrong state":  {domain.ErrInvalidState, http.StatusConflict},
	} {
		t.Run(name, func(t *testing.T) {
			spy := &knowledgeSpy{err: tc.err}
			if w := send(knowledgeRouter(recruiterUser, spy), http.MethodPost, "/knowledge-documents/"+uuid.NewString()+"/approve", nil, ""); w.Code != tc.want {
				t.Fatalf("code %d, want %d", w.Code, tc.want)
			}
		})
	}
}

func TestKnowledgePostingDocuments_TakesIDs(t *testing.T) {
	spy := &knowledgeSpy{}
	a := uuid.New()
	body := bytes.NewBufferString(`{"document_ids":["` + a.String() + `"]}`)
	if w := send(knowledgeRouter(recruiterUser, spy), http.MethodPut, "/job-postings/"+uuid.NewString()+"/knowledge-documents", body, "application/json"); w.Code != http.StatusOK || len(spy.ids) != 1 || spy.ids[0] != a {
		t.Fatalf("code %d, ids %v", w.Code, spy.ids)
	}
	body = bytes.NewBufferString(`{"document_ids":["not-an-id"]}`)
	if w := send(knowledgeRouter(recruiterUser, spy), http.MethodPut, "/job-postings/"+uuid.NewString()+"/knowledge-documents", body, "application/json"); w.Code != http.StatusBadRequest {
		t.Fatalf("bad id: %d", w.Code)
	}
}

func TestKnowledgePreview_ReturnsTheAnswerAndCitations(t *testing.T) {
	spy := &knowledgeSpy{preview: knowledgeservice.Preview{
		Answer:   domain.Answer{Text: "Staff may work from home.", Source: domain.SourceGrounded},
		Passages: []domain.Hit{{DocumentTitle: "Handbook", SectionTitle: "Remote work", Content: "Staff may work from home two days a week."}},
	}}
	body := bytes.NewBufferString(`{"question":"Can I work remotely?"}`)
	w := send(knowledgeRouter(recruiterUser, spy), http.MethodPost, "/job-postings/"+uuid.NewString()+"/reverse-preview", body, "application/json")
	if w.Code != http.StatusOK || spy.question != "Can I work remotely?" {
		t.Fatalf("code %d, question %q", w.Code, spy.question)
	}
	var got struct {
		Data struct {
			Text        string `json:"text"`
			Source      string `json:"source"`
			FixedReason string `json:"fixed_reason"`
			Citations   []struct {
				DocumentTitle string `json:"document_title"`
				SectionTitle  string `json:"section_title"`
				Content       string `json:"content"`
			} `json:"citations"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Data.Source != "grounded" || len(got.Data.Citations) != 1 || got.Data.Citations[0].SectionTitle != "Remote work" {
		t.Fatalf("%s", w.Body.String())
	}
	if strings.Contains(w.Body.String(), "passage_id") {
		t.Fatal("internal ids leaked")
	}
}

func TestKnowledgeCandidateQuestions(t *testing.T) {
	spy := &knowledgeSpy{}
	path := "/job-postings/" + uuid.NewString() + "/applications/" + uuid.NewString() + "/reverse-questions"
	w := send(knowledgeRouter(recruiterUser, spy), http.MethodGet, path, nil, "")
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"documents":["Handbook"]`) {
		t.Fatalf("code %d, body %s", w.Code, w.Body.String())
	}
	spy.err = domain.ErrForbidden
	if w := send(knowledgeRouter(recruiterUser, spy), http.MethodGet, path, nil, ""); w.Code != http.StatusForbidden {
		t.Fatalf("forbidden: %d", w.Code)
	}
}

// The file name, never the browser, decides the type the presigned PUT is bound to.
func TestKnowledgeCreateUpload_TypeComesFromTheFileName(t *testing.T) {
	spy := &knowledgeSpy{}
	w := send(knowledgeRouter(recruiterUser, spy), http.MethodPost, "/knowledge-documents/uploads",
		bytes.NewBufferString(`{"file_name":"Handbook.DOCX","size_bytes":42}`), "application/json")
	if w.Code != http.StatusCreated {
		t.Fatalf("status = %d, body = %s", w.Code, w.Body)
	}
	if spy.ticket.ContentType != domain.MimeDOCX || spy.ticket.SizeBytes != 42 {
		t.Fatalf("ticket request = %+v", spy.ticket)
	}
	w = send(knowledgeRouter(recruiterUser, &knowledgeSpy{}), http.MethodPost, "/knowledge-documents/uploads",
		bytes.NewBufferString(`{"file_name":"photo.png","size_bytes":42}`), "application/json")
	if w.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("unsupported type status = %d", w.Code)
	}
}

func TestKnowledgeUpload_JSONTakesTheStagedUpload(t *testing.T) {
	spy := &knowledgeSpy{}
	id := uuid.New()
	w := send(knowledgeRouter(recruiterUser, spy), http.MethodPost, "/knowledge-documents",
		bytes.NewBufferString(`{"upload_id":"`+id.String()+`","file_name":"notes.md","title":"Notes"}`), "application/json")
	if w.Code != http.StatusCreated {
		t.Fatalf("status = %d, body = %s", w.Code, w.Body)
	}
	if spy.staged != id || spy.upload.MimeType != domain.MimeMarkdown || spy.upload.Title != "Notes" || spy.uploads != 0 {
		t.Fatalf("staged = %s, upload = %+v, multipart uploads = %d", spy.staged, spy.upload, spy.uploads)
	}
}
