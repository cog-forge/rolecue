//go:build integration

package router

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	rbdomain "github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	rbrepo "github.com/cog-forge/rolecue/api/internal/features/reusablebank/repository"
	rbservice "github.com/cog-forge/rolecue/api/internal/features/reusablebank/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"
)

type httpFixture struct {
	t      *testing.T
	engine *gin.Engine
	core   *rbservice.Service
	owner  uuid.UUID
}

func newHTTPFixture(t *testing.T) *httpFixture {
	t.Helper()
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	owner := uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO public.users (id, email, name, role, email_verified) VALUES ($1,$2,'T','recruiter',true)`,
		owner, fmt.Sprintf("qb2-http-%s@test.local", owner.String()[:8])); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(context.Background(), `DELETE FROM public.users WHERE id=$1`, owner) })

	gin.SetMode(gin.TestMode)
	core := rbservice.NewService(rbrepo.NewRepository(pool))
	qb := qbank2.NewService(pool, core)
	core.SetOptionPolicy(qb)
	rb := handler.NewReusableBankHandler(core)
	rb.QB2 = handler.NewQBank2Handler(qb)
	auth := routerAuth{user: authdomain.User{ID: owner, Role: "recruiter", EmailVerified: true, OnboardingRoleSelected: true, OnboardingCompleted: true}}
	cfg := &config.Config{CORS: config.CORSConfig{AllowOrigins: []string{"http://localhost:3000"}}}
	engine := NewRouter(cfg, &logger.Logger{Logger: zap.NewNop()}, handler.NewAuthHandler(auth),
		handler.NewHealthHandler(), &handler.RoleProfileHandler{}, &handler.ProfileHandler{},
		handler.NewWalletHandler(&routerWallet{}), handler.NewQuestionBankHandler(nil, time.Minute),
		&handler.ModerationHandler{}, &handler.OnboardingHandler{}, &handler.AccountsHandler{}, &handler.InventoryHandler{}, &handler.AvatarCreateHandler{}, &handler.VoiceCatalogHandler{}, &handler.JobPostingHandler{}, &handler.VoiceHandler{}, &handler.JobBoardHandler{}, &handler.EvaluationHandler{}, &handler.ApplicationHandler{}, &handler.AdminInterviewsHandler{}, &handler.AdminOverviewHandler{}, &handler.InterviewHandlers{}).
		WithReusableBankHandler(rb).Setup()
	return &httpFixture{t: t, engine: engine, core: core, owner: owner}
}

type envelope struct {
	Success bool            `json:"success"`
	Data    json.RawMessage `json:"data"`
	Error   struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

func (f *httpFixture) call(method, path, body string) (int, envelope) {
	f.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Origin", "http://localhost:3000")
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	f.engine.ServeHTTP(w, req)
	var env envelope
	_ = json.Unmarshal(w.Body.Bytes(), &env)
	return w.Code, env
}

const qb = "/recruiter/question-bank"

// QB2-H01: the JSON the front end relies on, end to end through the router.
func TestOptionsHTTPContract(t *testing.T) {
	f := newHTTPFixture(t)

	code, env := f.call(http.MethodGet, qb+"/options", "")
	if code != 200 || !env.Success {
		t.Fatalf("list: %d %s", code, env.Error.Code)
	}
	var list struct {
		Options map[string][]qbank2.Option `json:"options"`
	}
	if err := json.Unmarshal(env.Data, &list); err != nil {
		t.Fatal(err)
	}
	for _, kind := range qbank2.OptionKinds {
		if len(list.Options[kind]) == 0 {
			t.Errorf("list %s is missing", kind)
		}
	}

	// create → 201 with the option
	code, env = f.call(http.MethodPost, qb+"/options/difficulty", `{"name":"  Expert ","color":"#7C3AED","description":"Staff level"}`)
	if code != http.StatusCreated {
		t.Fatalf("create: %d %s %s", code, env.Error.Code, env.Error.Message)
	}
	var created qbank2.Option
	_ = json.Unmarshal(env.Data, &created)
	if created.Key != "expert" || created.Name != "Expert" || created.Color != "#7c3aed" {
		t.Fatalf("created: %+v", created)
	}
	// duplicate name → 409
	if code, env = f.call(http.MethodPost, qb+"/options/difficulty", `{"name":"EXPERT"}`); code != http.StatusConflict || env.Error.Code != "QUESTION_BANK_LABEL_EXISTS" {
		t.Errorf("duplicate: %d %s", code, env.Error.Code)
	}
	// unknown list, bad colour, unknown JSON field → 400
	for name, c := range map[string][2]string{
		"unknown list":  {qb + "/options/nonsense", `{"name":"X"}`},
		"bad colour":    {qb + "/options/difficulty", `{"name":"Y","color":"red"}`},
		"unknown field": {qb + "/options/difficulty", `{"name":"Z","colour":"#fff"}`},
		"empty name":    {qb + "/options/difficulty", `{"name":" "}`},
	} {
		if code, _ := f.call(http.MethodPost, c[0], c[1]); code != http.StatusBadRequest && code != http.StatusUnprocessableEntity {
			t.Errorf("%s: got %d", name, code)
		}
	}

	// patch: rename; description null clears; empty patch is refused
	if code, env = f.call(http.MethodPatch, qb+"/options/difficulty/expert", `{"name":"Principal","description":null}`); code != 200 {
		t.Fatalf("patch: %d %s", code, env.Error.Message)
	}
	var patched qbank2.Option
	_ = json.Unmarshal(env.Data, &patched)
	if patched.Name != "Principal" || patched.Description != nil || patched.Key != "expert" {
		t.Errorf("patched: %+v", patched)
	}
	if code, _ = f.call(http.MethodPatch, qb+"/options/difficulty/expert", `{}`); code == 200 {
		t.Error("an empty patch was accepted")
	}
	if code, _ = f.call(http.MethodPatch, qb+"/options/difficulty/ghost", `{"name":"G"}`); code != http.StatusNotFound {
		t.Errorf("unknown key: %d", code)
	}
	// a status cannot be hidden
	if code, env = f.call(http.MethodPatch, qb+"/options/status/draft", `{"hidden":true}`); code != http.StatusBadRequest && code != http.StatusUnprocessableEntity {
		t.Errorf("hide status: %d %s", code, env.Error.Code)
	}

	// reorder → {"options":[...]} in the sent order
	code, env = f.call(http.MethodPut, qb+"/options/difficulty/order", `{"keys":["expert","hard","medium","easy"]}`)
	if code != 200 {
		t.Fatalf("order: %d %s", code, env.Error.Message)
	}
	var ordered struct {
		Options []qbank2.Option `json:"options"`
	}
	_ = json.Unmarshal(env.Data, &ordered)
	if len(ordered.Options) != 4 || ordered.Options[0].Key != "expert" || ordered.Options[3].Key != "easy" {
		t.Errorf("order: %+v", ordered.Options)
	}

	// reset a customised built-in
	f.call(http.MethodPatch, qb+"/options/difficulty/easy", `{"name":"Beginner"}`)
	code, env = f.call(http.MethodPost, qb+"/options/difficulty/easy/reset", ``)
	var reset qbank2.Option
	_ = json.Unmarshal(env.Data, &reset)
	if code != 200 || reset.Name != "Easy" || reset.Customized {
		t.Errorf("reset: %d %+v", code, reset)
	}

	// a question holds the custom value; delete moves it with ?replace_with=
	q, err := f.core.Create(context.Background(), f.owner, "recruiter", rbdomain.CreateInput{Content: "Describe how you design a retry policy"})
	if err != nil {
		t.Fatal(err)
	}
	code, env = f.call(http.MethodGet, qb+"/"+q.ID.String(), "")
	var item qbank2.WorkItem
	_ = json.Unmarshal(env.Data, &item)
	body := fmt.Sprintf(`{"expected_updated_at":%q,"difficulty":"expert","status_key":null}`, item.UpdatedAt.Format(time.RFC3339Nano))
	if code, env = f.call(http.MethodPatch, qb+"/"+q.ID.String()+"/work-item", body); code != 200 {
		t.Fatalf("work-item patch: %d %s %s", code, env.Error.Code, env.Error.Message)
	}
	code, env = f.call(http.MethodDelete, qb+"/options/difficulty/expert?replace_with=hard", "")
	var del struct {
		Updated int64 `json:"questions_updated"`
	}
	_ = json.Unmarshal(env.Data, &del)
	if code != 200 || del.Updated != 1 {
		t.Fatalf("delete: %d %+v %s", code, del, env.Error.Message)
	}
	// built-in delete is refused; unknown list refused
	if code, _ = f.call(http.MethodDelete, qb+"/options/difficulty/easy", ""); code == 200 {
		t.Error("a built-in value was deleted")
	}

	// custom status through the work item endpoint
	f.call(http.MethodPost, qb+"/options/status", `{"name":"In review"}`)
	code, env = f.call(http.MethodGet, qb+"/"+q.ID.String(), "")
	_ = json.Unmarshal(env.Data, &item)
	body = fmt.Sprintf(`{"expected_updated_at":%q,"status_key":"in_review"}`, item.UpdatedAt.Format(time.RFC3339Nano))
	if code, env = f.call(http.MethodPatch, qb+"/"+q.ID.String()+"/work-item", body); code != 200 {
		t.Fatalf("status patch: %d %s", code, env.Error.Message)
	}
	_ = json.Unmarshal(env.Data, &item)
	if item.Status != "in_review" || item.StatusKey == nil || *item.StatusKey != "in_review" {
		t.Errorf("status on the wire: %q %v", item.Status, item.StatusKey)
	}
	// search counts carry the custom status key
	code, env = f.call(http.MethodPost, qb+"/search", `{"filter":{}}`)
	var res qbank2.SearchResult
	_ = json.Unmarshal(env.Data, &res)
	if code != 200 || res.Counts["in_review"] != 1 {
		t.Errorf("search counts: %d %v", code, res.Counts)
	}
}

// QB2-H02: preferences on the wire.
func TestPreferencesHTTPContract(t *testing.T) {
	f := newHTTPFixture(t)
	code, env := f.call(http.MethodGet, qb+"/preferences", "")
	if code != 200 {
		t.Fatalf("get: %d", code)
	}
	var p qbank2.Prefs
	_ = json.Unmarshal(env.Data, &p)
	if p.View.PageSize != 25 || p.Required == nil || p.Defaults.LabelIDs == nil || p.FilterFields.Hidden == nil {
		t.Fatalf("defaults must carry empty arrays, not null: %s", env.Data)
	}
	put := `{"defaults":{"difficulty":"easy","question_type":null,"level_id":null,"topic_id":null,"label_ids":[],"answer_time_seconds":120},
		"required":["difficulty","topic"],"view":{"page_size":50,"sort_field":"created","sort_dir":"asc","columns":["key","status"]},
		"filter_fields":{"hidden":["source"],"order":["status","labels"]}}`
	if code, env = f.call(http.MethodPut, qb+"/preferences", put); code != 200 {
		t.Fatalf("put: %d %s", code, env.Error.Message)
	}
	_ = json.Unmarshal(env.Data, &p)
	if p.View.PageSize != 50 || len(p.Required) != 2 || p.Defaults.AnswerTime == nil || *p.Defaults.AnswerTime != 120 {
		t.Errorf("put result: %+v", p)
	}
	// create now needs a difficulty and a topic
	code, env = f.call(http.MethodPost, qb, `{"content":"A new question about idempotency"}`)
	if code != http.StatusBadRequest && code != http.StatusUnprocessableEntity {
		t.Fatalf("create without required fields: %d %s", code, env.Error.Code)
	}
	if env.Error.Code != "QUESTION_BANK_FIELD_INVALID" {
		t.Errorf("code: %s", env.Error.Code)
	}
	// bad references and bad shapes are refused
	for name, body := range map[string]string{
		"unknown difficulty": `{"defaults":{"difficulty":"insane","label_ids":[]},"required":[],"view":{},"filter_fields":{"hidden":[],"order":[]}}`,
		"unrequirable":       `{"defaults":{"label_ids":[]},"required":["expected_answer"],"view":{},"filter_fields":{"hidden":[],"order":[]}}`,
		"bad page size":      `{"defaults":{"label_ids":[]},"required":[],"view":{"page_size":7},"filter_fields":{"hidden":[],"order":[]}}`,
		"unknown field":      `{"defaults":{"label_ids":[]},"required":[],"view":{},"filter_fields":{"hidden":[],"order":[]},"extra":1}`,
	} {
		if code, _ := f.call(http.MethodPut, qb+"/preferences", body); code != http.StatusBadRequest && code != http.StatusUnprocessableEntity {
			t.Errorf("%s: got %d", name, code)
		}
	}
	// field descriptors follow the saved order and hidden set
	code, env = f.call(http.MethodGet, qb+"/fields", "")
	var fields struct {
		Fields []qbank2.FieldDescriptor `json:"fields"`
	}
	_ = json.Unmarshal(env.Data, &fields)
	if code != 200 || len(fields.Fields) < 3 || fields.Fields[0].Key != "status" || fields.Fields[1].Key != "labels" {
		t.Fatalf("fields order: %d %v", code, fields.Fields[:min(3, len(fields.Fields))])
	}
	hidden := ""
	for _, d := range fields.Fields {
		if d.Hidden {
			hidden += d.Key + ","
		}
	}
	if hidden != "source," {
		t.Errorf("hidden fields: %q", hidden)
	}
}
