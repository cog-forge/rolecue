package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type fakeReusableBankService struct {
	listQuery  domain.ListQuery
	createIn   domain.CreateInput
	updateID   uuid.UUID
	updateIn   domain.UpdatePatch
	createErr  error
	listResult domain.ListResult
}

func (f *fakeReusableBankService) List(_ context.Context, _ uuid.UUID, _ string, q domain.ListQuery) (domain.ListResult, error) {
	f.listQuery = q
	return f.listResult, nil
}
func (f *fakeReusableBankService) ListTags(context.Context, uuid.UUID, string) ([]string, error) {
	return []string{"go", "sql"}, nil
}
func (f *fakeReusableBankService) Create(_ context.Context, _ uuid.UUID, _ string, in domain.CreateInput) (domain.Question, error) {
	f.createIn = in
	if f.createErr != nil {
		return domain.Question{}, f.createErr
	}
	return domain.Question{ID: uuid.New(), Content: in.Content, Tags: []string{}, IsActive: true}, nil
}
func (f *fakeReusableBankService) Update(_ context.Context, _ uuid.UUID, _ string, id uuid.UUID, patch domain.UpdatePatch) (domain.Question, error) {
	f.updateID = id
	f.updateIn = patch
	return domain.Question{ID: id, Tags: []string{}, IsActive: true}, nil
}
func (f *fakeReusableBankService) Delete(context.Context, uuid.UUID, string, uuid.UUID) error {
	return nil
}
func (f *fakeReusableBankService) BulkSavePreview(context.Context, uuid.UUID, string, domain.BulkSavePreviewInput) (domain.BulkSavePreviewResult, error) {
	return domain.BulkSavePreviewResult{Items: []domain.BulkSavePreviewItem{}}, nil
}
func (f *fakeReusableBankService) BulkSaveConfirm(context.Context, uuid.UUID, string, domain.BulkSaveConfirmInput) (domain.BulkSaveConfirmResult, error) {
	return domain.BulkSaveConfirmResult{Outcomes: []domain.BulkSaveOutcome{}}, nil
}

func (f *fakeReusableBankService) ListTopics(context.Context, uuid.UUID, string) ([]domain.Topic, error) {
	return nil, nil
}
func (f *fakeReusableBankService) CreateCustomSubtopic(context.Context, uuid.UUID, string, *uuid.UUID, string) (domain.Topic, error) {
	return domain.Topic{}, nil
}
func (f *fakeReusableBankService) AdminListTopics(context.Context, string) ([]domain.Topic, error) {
	return nil, nil
}
func (f *fakeReusableBankService) AdminCreateTopic(context.Context, string, *uuid.UUID, string) (domain.Topic, error) {
	return domain.Topic{}, nil
}
func (f *fakeReusableBankService) AdminUpdateTopic(context.Context, string, uuid.UUID, string) (domain.Topic, error) {
	return domain.Topic{}, nil
}
func (f *fakeReusableBankService) AdminDeleteTopic(context.Context, string, uuid.UUID) error {
	return nil
}
func (f *fakeReusableBankService) ListFrameworks(context.Context, uuid.UUID, string) ([]domain.ClassificationFramework, error) {
	return nil, nil
}
func (f *fakeReusableBankService) AdminListFrameworks(context.Context, string) ([]domain.ClassificationFramework, error) {
	return nil, nil
}
func (f *fakeReusableBankService) AdminCreateFramework(context.Context, string, domain.UpsertFrameworkInput) (domain.ClassificationFramework, error) {
	return domain.ClassificationFramework{}, nil
}
func (f *fakeReusableBankService) AdminUpdateFramework(context.Context, string, uuid.UUID, domain.UpsertFrameworkInput) (domain.ClassificationFramework, error) {
	return domain.ClassificationFramework{}, nil
}
func (f *fakeReusableBankService) AdminSetDefaultFramework(context.Context, string, uuid.UUID) error {
	return nil
}
func (f *fakeReusableBankService) AdminDeleteFramework(context.Context, string, uuid.UUID) error {
	return nil
}
func (f *fakeReusableBankService) BulkClassify(context.Context, uuid.UUID, string, domain.BulkClassifyInput) (domain.BulkClassifyResult, error) {
	return domain.BulkClassifyResult{}, nil
}

func newReusableBankRouter(svc ReusableBankService) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("auth.middleware.currentUser", authdomain.User{ID: uuid.New(), Role: "recruiter"})
		c.Next()
	})
	h := NewReusableBankHandler(svc)
	r.GET("/recruiter/question-bank", h.List)
	r.GET("/recruiter/question-bank/tags", h.ListTags)
	r.POST("/recruiter/question-bank", h.Create)
	r.PATCH("/recruiter/question-bank/:id", h.Update)
	r.DELETE("/recruiter/question-bank/:id", h.Delete)
	r.POST("/recruiter/question-bank/bulk-save/preview", h.BulkSavePreview)
	r.POST("/recruiter/question-bank/bulk-save/confirm", h.BulkSaveConfirm)
	return r
}

func TestReusableBankHandlerListQueryParsing(t *testing.T) {
	svc := &fakeReusableBankService{}
	r := newReusableBankRouter(svc)

	levelID := uuid.New()
	metric1, metric2 := uuid.New(), uuid.New()
	url := "/recruiter/question-bank?status=needs_attention&ready_only=true&tags[]=go&tags=sql&level_id=" + levelID.String() + "&metric_ids[]=" + metric1.String() + "&metric_ids=" + metric2.String() + "&sort=most_used&limit=25&offset=10"
	req := httptest.NewRequest(http.MethodGet, url, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body=%s", w.Code, w.Body.String())
	}
	if svc.listQuery.Status != "needs_attention" || !svc.listQuery.ReadyOnly || svc.listQuery.Sort != "most_used" {
		t.Fatalf("unexpected query: %+v", svc.listQuery)
	}
	if len(svc.listQuery.Tags) != 2 || len(svc.listQuery.MetricIDs) != 2 {
		t.Fatalf("unexpected array params: tags=%v metrics=%v", svc.listQuery.Tags, svc.listQuery.MetricIDs)
	}
	if svc.listQuery.LevelID == nil || *svc.listQuery.LevelID != levelID {
		t.Fatalf("unexpected level_id: %v", svc.listQuery.LevelID)
	}
}

func TestReusableBankHandlerRejectsUnknownFieldsAndReturns409Details(t *testing.T) {
	existingID := uuid.New()
	svc := &fakeReusableBankService{
		createErr: apperror.New(apperror.CodeQuestionBankSimilarFound, "similar question found").WithDetails(
			domain.DuplicateConflictDetails{
				Existing:        domain.ExistingSummary{ID: existingID, Content: "Explain Go channels?"},
				SimilarityScore: 0.85,
			},
		),
	}
	r := newReusableBankRouter(svc)

	// Unknown field -> 400
	req := httptest.NewRequest(http.MethodPost, "/recruiter/question-bank", bytes.NewBufferString(`{"content":"Hello","unknown":1}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("unknown field status = %d, want 400", w.Code)
	}

	// Similar conflict -> 409 with error.details.existing
	req2 := httptest.NewRequest(http.MethodPost, "/recruiter/question-bank", bytes.NewBufferString(`{"content":"Explain Go channels"}`))
	req2.Header.Set("Content-Type", "application/json")
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusConflict {
		t.Fatalf("similar status = %d, want 409; body=%s", w2.Code, w2.Body.String())
	}
	var env struct {
		Error struct {
			Code    string `json:"code"`
			Details struct {
				Existing struct {
					ID uuid.UUID `json:"id"`
				} `json:"existing"`
				SimilarityScore float64 `json:"similarity_score"`
			} `json:"details"`
		} `json:"error"`
	}
	if err := json.Unmarshal(w2.Body.Bytes(), &env); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if env.Error.Code != "QUESTION_BANK_SIMILAR_FOUND" || env.Error.Details.Existing.ID != existingID || env.Error.Details.SimilarityScore != 0.85 {
		t.Fatalf("unexpected 409 envelope: %+v", env)
	}
}

func TestReusableBankHandlerPatchNullVsOmitted(t *testing.T) {
	svc := &fakeReusableBankService{}
	r := newReusableBankRouter(svc)
	id := uuid.New()
	ts := time.Date(2026, 12, 8, 10, 0, 0, 0, time.UTC).Format(time.RFC3339Nano)

	body := `{"expected_updated_at":"` + ts + `","rubric_id":null,"difficulty":"hard"}`
	req := httptest.NewRequest(http.MethodPatch, "/recruiter/question-bank/"+id.String(), bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body=%s", w.Code, w.Body.String())
	}
	if !svc.updateIn.SetRubric || svc.updateIn.RubricID != nil {
		t.Fatalf("expected explicit null rubric_id, got SetRubric=%v RubricID=%v", svc.updateIn.SetRubric, svc.updateIn.RubricID)
	}
	if svc.updateIn.SetLevel || svc.updateIn.SetExpectedAnswer || svc.updateIn.SetTags {
		t.Fatalf("expected omitted fields to stay unset: %+v", svc.updateIn)
	}
	if !svc.updateIn.SetDifficulty || svc.updateIn.Difficulty == nil || *svc.updateIn.Difficulty != "hard" {
		t.Fatalf("expected difficulty=hard, got %+v", svc.updateIn.Difficulty)
	}
}

func (f *fakeReusableBankService) RenameCustomTopic(context.Context, uuid.UUID, string, uuid.UUID, string) (domain.Topic, error) {
	return domain.Topic{}, nil
}

func (f *fakeReusableBankService) DeleteCustomTopic(context.Context, uuid.UUID, string, uuid.UUID) error {
	return nil
}
