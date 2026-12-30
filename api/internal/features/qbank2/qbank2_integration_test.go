//go:build integration

package qbank2_test

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	rbdomain "github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	rbrepo "github.com/cog-forge/rolecue/api/internal/features/reusablebank/repository"
	rbservice "github.com/cog-forge/rolecue/api/internal/features/reusablebank/service"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func setup(t *testing.T) (context.Context, *pgxpool.Pool, *qbank2.Service, *rbservice.Service) {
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
	core := rbservice.NewService(rbrepo.NewRepository(pool))
	svc := qbank2.NewService(pool, core)
	core.SetOptionPolicy(svc) // the same wiring as the provider: difficulty and types are the account's own lists
	return ctx, pool, svc, core
}

func seedUser(t *testing.T, ctx context.Context, pool *pgxpool.Pool, role string) uuid.UUID {
	t.Helper()
	id := uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO public.users (id, email, name, role, email_verified) VALUES ($1,$2,'T',$3,true)`,
		id, fmt.Sprintf("qb2-%s@test.local", id.String()[:8]), role); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(context.Background(), `DELETE FROM public.users WHERE id=$1`, id) })
	return id
}

func mustCreate(t *testing.T, ctx context.Context, core *rbservice.Service, owner uuid.UUID, text string) rbdomain.Question {
	t.Helper()
	q, err := core.Create(ctx, owner, "recruiter", rbdomain.CreateInput{Content: text})
	if err != nil {
		t.Fatalf("create %q: %v", text, err)
	}
	return q
}

// QB2-I02: the work item lifecycle: key, labels, filters, history, archive with reason, restore, bulk.
func TestWorkItemLifecycle(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")

	q1 := mustCreate(t, ctx, core, owner, "How would you detect a goroutine leak in a Go service?")
	q2 := mustCreate(t, ctx, core, owner, "Explain database transaction isolation levels")

	item, err := svc.Get(ctx, owner, "recruiter", q1.ID.String())
	if err != nil {
		t.Fatal(err)
	}
	if item.Key != "QB-1" || item.Status != qbank2.StatusDraft {
		t.Fatalf("want QB-1 draft, got %s %s", item.Key, item.Status)
	}
	if byKey, err := svc.Get(ctx, owner, "recruiter", "qb-2"); err != nil || byKey.ID != q2.ID {
		t.Fatalf("lookup by key failed: %v", err)
	}

	// Label + extras in one patch (core untouched).
	label, err := svc.CreateLabel(ctx, owner, "recruiter", "Concurrency", "teal", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateLabel(ctx, owner, "recruiter", "concurrency", "red", nil); !apperror.IsCode(err, apperror.CodeQuestionBankLabelExists) {
		t.Fatalf("duplicate label should conflict, got %v", err)
	}
	secs := int32(180)
	notes := "asked in the 2026 loop"
	item, err = svc.Patch(ctx, owner, "recruiter", q1.ID, qbank2.PatchInput{
		ExpectedUpdatedAt: item.UpdatedAt,
		SetLabels:         true, LabelIDs: []uuid.UUID{label.ID},
		SetAnswerTime: true, AnswerTime: &secs,
		SetProbes: true, Probes: []string{"How would pprof help?"},
		SetNotes: true, Notes: &notes,
	})
	if err != nil {
		t.Fatalf("patch extras: %v", err)
	}
	if len(item.Labels) != 1 || item.Labels[0].ID != label.ID || *item.AnswerTimeSeconds != 180 || len(item.FollowUpProbes) != 1 {
		t.Fatalf("extras not applied: %+v", item)
	}

	// Stale write is refused.
	if _, err := svc.Patch(ctx, owner, "recruiter", q1.ID, qbank2.PatchInput{ExpectedUpdatedAt: time.Now().Add(-time.Hour), SetNotes: true, Notes: &notes}); !apperror.IsCode(err, apperror.CodeQuestionBankStale) {
		t.Fatalf("want stale, got %v", err)
	}

	// Dynamic filter: labels in + facets.
	res, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{And: []qbank2.Node{{Field: "labels", Op: "in", Values: []string{label.ID.String()}}}}})
	if err != nil || len(res.Items) != 1 || res.Items[0].ID != q1.ID || res.Total != 1 {
		t.Fatalf("label filter: %v %+v", err, res)
	}
	facet, err := svc.Options(ctx, owner, "recruiter", "labels", "", qbank2.Node{})
	if err != nil || len(facet.Options) == 0 {
		t.Fatalf("facets: %v %+v", err, facet)
	}
	if res, err = svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "bogus", Op: "in", Values: []string{"x"}}}); !apperror.IsCode(err, apperror.CodeQuestionBankFilterInvalid) {
		t.Fatalf("unknown field must be refused, got %v", err)
	}

	// Keyset pagination: two pages of one.
	page1, _ := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Page: struct {
		Limit  int    `json:"limit"`
		Cursor string `json:"cursor"`
		Offset int    `json:"offset"`
	}{Limit: 1}})
	if len(page1.Items) != 1 || page1.NextCursor == nil {
		t.Fatalf("page1: %+v", page1)
	}
	page2, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Page: struct {
		Limit  int    `json:"limit"`
		Cursor string `json:"cursor"`
		Offset int    `json:"offset"`
	}{Limit: 1, Cursor: *page1.NextCursor}})
	if err != nil || len(page2.Items) != 1 || page2.Items[0].ID == page1.Items[0].ID {
		t.Fatalf("page2: %v %+v", err, page2)
	}

	// Archive with a reason, hidden by default, visible with status filter, restore.
	reason := "outdated"
	item, _ = svc.Get(ctx, owner, "recruiter", q2.ID.String())
	if _, err := svc.Patch(ctx, owner, "recruiter", q2.ID, qbank2.PatchInput{ExpectedUpdatedAt: item.UpdatedAt, IsActive: boolPtr(false), ArchiveReason: &reason}); err != nil {
		t.Fatalf("archive: %v", err)
	}
	res, _ = svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{})
	if len(res.Items) != 1 {
		t.Fatalf("archived must be hidden by default, got %d", len(res.Items))
	}
	res, _ = svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "status", Op: "in", Values: []string{"archived"}}})
	if len(res.Items) != 1 || res.Items[0].ArchiveReason == nil || *res.Items[0].ArchiveReason != "outdated" {
		t.Fatalf("archived search: %+v", res.Items)
	}
	events, err := svc.Events(ctx, owner, "recruiter", q2.ID)
	if err != nil || events[0].Type != "archived" {
		t.Fatalf("events: %v %+v", err, events)
	}
	out, err := svc.BulkRestore(ctx, owner, "recruiter", []qbank2.BulkItem{{ID: q2.ID}})
	if err != nil || out.Items[0].Outcome != "restored" {
		t.Fatalf("bulk restore: %v %+v", err, out)
	}
	out, err = svc.BulkArchive(ctx, owner, "recruiter", []qbank2.BulkItem{{ID: q1.ID}, {ID: q2.ID}, {ID: uuid.New()}}, &reason, nil)
	if err != nil || out.Items[0].Outcome != "archived" || out.Items[1].Outcome != "archived" || out.Items[2].Outcome != "failed_not_found" {
		t.Fatalf("bulk archive: %v %+v", err, out)
	}

	// Versions: editing content writes version 2 and revert makes version 3.
	cur, _ := svc.Get(ctx, owner, "recruiter", q2.ID.String())
	restored, err := svc.BulkRestore(ctx, owner, "recruiter", []qbank2.BulkItem{{ID: q2.ID}})
	if err != nil || restored.Items[0].Outcome != "restored" {
		t.Fatal(err, restored)
	}
	cur, _ = svc.Get(ctx, owner, "recruiter", q2.ID.String())
	newText := "Explain database transaction isolation levels and their anomalies"
	cur, err = svc.Patch(ctx, owner, "recruiter", q2.ID, qbank2.PatchInput{ExpectedUpdatedAt: cur.UpdatedAt, Content: &newText})
	if err != nil {
		t.Fatalf("edit content: %v", err)
	}
	versions, _ := svc.Versions(ctx, owner, "recruiter", q2.ID)
	if len(versions) != 2 {
		t.Fatalf("want 2 versions, got %d", len(versions))
	}
	if _, err = svc.Revert(ctx, owner, "recruiter", q2.ID, 1, cur.UpdatedAt); err != nil {
		t.Fatalf("revert: %v", err)
	}
	if versions, _ = svc.Versions(ctx, owner, "recruiter", q2.ID); len(versions) != 3 {
		t.Fatalf("revert must add a version, got %d", len(versions))
	}

	// Links.
	if err := svc.AddLink(ctx, owner, "recruiter", q2.ID, "QB-1", "variant_of"); err != nil {
		t.Fatal(err)
	}
	if links, _ := svc.Links(ctx, owner, "recruiter", q1.ID); len(links) != 1 || links[0].Direction != "incoming" {
		t.Fatalf("links: %+v", links)
	}
	if err := svc.AddLink(ctx, owner, "recruiter", q2.ID, "QB-2", "variant_of"); err == nil {
		t.Fatal("self link must fail")
	}
}

func boolPtr(b bool) *bool { return &b }

// QB2-I03: plan and override limits, with source, and the capacity check through the shared resolver.
func TestEntitlementsResolutionAndCustomFieldGate(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	admin := seedUser(t, ctx, pool, "admin")

	// Custom fields, labels and saved filters are not capped: an override of 0 changes nothing.
	if err := svc.AdminSetOverride(ctx, admin, "admin", owner, qbank2.KeyMaxCustomFields, float64(0), "test: no cap on creation", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateFieldDefinition(ctx, owner, "recruiter", qbank2.FieldDefInput{Key: "gated", Name: "Gated", Type: "text"}); err != nil {
		t.Fatalf("creating a field must not be gated, got %v", err)
	}
	if err := svc.AdminSetOverride(ctx, admin, "admin", owner, qbank2.KeyMaxCustomFields, nil, "test: back to plan", nil); err != nil {
		t.Fatal(err)
	}
	// The system default now allows a few fields out of the box.
	if n, _, _ := svc.Ents.Int(ctx, owner, qbank2.KeyMaxCustomFields); n < 1 {
		t.Fatalf("custom fields should be usable by default, limit %d", n)
	}
	// Plans are removed: even if user_configs has a legacy plan_tier, everyone resolves to the unified system default.
	if _, err := pool.Exec(ctx, `INSERT INTO public.user_configs (user_id, plan_tier) VALUES ($1,'growth') ON CONFLICT (user_id) DO UPDATE SET plan_tier='growth'`, owner); err != nil {
		t.Fatal(err)
	}
	svc.Ents.Invalidate(owner)
	def, err := svc.CreateFieldDefinition(ctx, owner, "recruiter", qbank2.FieldDefInput{Key: "client", Name: "Client", Type: "select", Options: []qbank2.FieldOption{{Label: "Acme"}, {Label: "Globex"}}})
	if err != nil {
		t.Fatalf("create field: %v", err)
	}
	defaultMaxActive, defaultSource, err := svc.Ents.Int(ctx, owner, qbank2.KeyMaxActive)
	if err != nil || defaultSource != qbank2.SourceSystem {
		t.Fatalf("want system default, got %d %s (err=%v)", defaultMaxActive, defaultSource, err)
	}
	eff, _ := svc.MyEntitlements(ctx, owner, "recruiter")
	for _, e := range eff {
		if e.Key == qbank2.KeyMaxActive && (e.Source != qbank2.SourceSystem || fmt.Sprint(e.Value) != fmt.Sprint(defaultMaxActive)) {
			t.Fatalf("want system default %d, got %+v", defaultMaxActive, e)
		}
	}

	// Override with expiry wins and is reported as such; clearing falls back to the unified system default.
	exp := time.Now().Add(time.Hour)
	if err := svc.AdminSetOverride(ctx, admin, "admin", owner, qbank2.KeyMaxActive, float64(7), "campaign", &exp); err != nil {
		t.Fatal(err)
	}
	n, source, _ := svc.Ents.Int(ctx, owner, qbank2.KeyMaxActive)
	if n != 7 || source != qbank2.SourceOverride {
		t.Fatalf("override: %d %s", n, source)
	}
	var sqlLimit int
	if err := pool.QueryRow(ctx, `SELECT public.resolve_entitlement_int($1,'qbank.max_active_questions',100)`, owner).Scan(&sqlLimit); err != nil || sqlLimit != 7 {
		t.Fatalf("SQL resolver must agree with Go: %d %v", sqlLimit, err)
	}
	if err := svc.AdminSetOverride(ctx, admin, "admin", owner, qbank2.KeyMaxActive, float64(0), "x", nil); err == nil {
		// value 0 is allowed by the definition; fine
	}
	if err := svc.AdminSetOverride(ctx, admin, "admin", owner, qbank2.KeyMaxActive, nil, "removed", nil); err != nil {
		t.Fatal(err)
	}
	if n, source, _ = svc.Ents.Int(ctx, owner, qbank2.KeyMaxActive); n != defaultMaxActive || source != qbank2.SourceSystem {
		t.Fatalf("after clearing: %d %s (want %d %s)", n, source, defaultMaxActive, qbank2.SourceSystem)
	}
	if err := pool.QueryRow(ctx, `SELECT public.resolve_entitlement_int($1,'qbank.max_active_questions',100)`, owner).Scan(&sqlLimit); err != nil || int64(sqlLimit) != defaultMaxActive {
		t.Fatalf("SQL resolver after clearing must agree with Go: %d vs %d (err=%v)", sqlLimit, defaultMaxActive, err)
	}
	if err := svc.AdminSetOverride(ctx, owner, "recruiter", owner, qbank2.KeyMaxActive, float64(5), "self", nil); !apperror.IsCode(err, apperror.CodeForbidden) {
		t.Fatalf("recruiters cannot set overrides, got %v", err)
	}

	// Custom field value flows through patch and search; select option ids are validated.
	core := rbservice.NewService(rbrepo.NewRepository(pool))
	q := mustCreate(t, ctx, core, owner, "Describe a rollout plan for a risky migration")
	item, _ := svc.Get(ctx, owner, "recruiter", q.ID.String())
	if _, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: item.UpdatedAt, CustomFields: map[string]any{"client": "nope"}}); !apperror.IsCode(err, apperror.CodeQuestionBankFieldInvalid) {
		t.Fatalf("bad option must be refused, got %v", err)
	}
	if _, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: item.UpdatedAt, CustomFields: map[string]any{"client": def.Options[0].ID}}); err != nil {
		t.Fatalf("custom field patch: %v", err)
	}
	res, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "cf.client", Op: "in", Values: []string{def.Options[0].ID}}})
	if err != nil || len(res.Items) != 1 {
		t.Fatalf("custom field filter: %v %+v", err, res)
	}
	raw, _ := json.Marshal(res.Items[0].CustomFields)
	if string(raw) != fmt.Sprintf(`{"client":%q}`, def.Options[0].ID) {
		t.Fatalf("custom fields: %s", raw)
	}
}

func TestPerformanceSkipRate(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	candidate := seedUser(t, ctx, pool, "candidate")

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("seed %q: %v", sql, err)
		}
	}
	add := func(table, columns, values string, args ...any) uuid.UUID {
		t.Helper()
		id := uuid.New()
		exec(`INSERT INTO public.`+table+` (id, `+columns+`) VALUES ($1, `+values+`)`, append([]any{id}, args...)...)
		t.Cleanup(func() {
			_, _ = pool.Exec(context.Background(), `DELETE FROM public.`+table+` WHERE id = $1`, id)
		})
		return id
	}

	jd := add("job_descriptions", "raw_text", "'JD'")
	posting := add("job_postings", "status, jd_id, recruiter_id, title", "'open', $2, $3, 'Backend'", jd, owner)
	app := add("applications", "job_posting_id, candidate_id, status", "$2, $3, 'interviewed'", posting, candidate)

	// Question 1: asked once and explicitly skipped (score = 0, signal_source = 'skip') -> SkipRate = 1.0 (100%).
	qSkipped := mustCreate(t, ctx, core, owner, "Explain Raft leader election")
	cqSkipped := add("core_questions", "jd_id, content, source_bank_question_id", "$2, 'Q1', $3", jd, qSkipped.ID)
	iv1 := add("interviews", "type, application_id, completed_at, evaluation_status", "'recruitment', $2, now(), 'completed'", app)
	exec(`INSERT INTO public.interview_questions (interview_id, position, core_question_id, spoken_text, asked_at, score, signal, signal_source)
	      VALUES ($1, 1, $2, 'Q', now(), 0, 'weak', 'skip')`, iv1, cqSkipped)
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM public.interview_questions WHERE interview_id = $1`, iv1)
	})

	perfSkipped, err := svc.Performance(ctx, owner, "recruiter", qSkipped.ID)
	if err != nil {
		t.Fatal(err)
	}
	if perfSkipped.TimesAsked != 1 || perfSkipped.SkipRate == nil || *perfSkipped.SkipRate != 1.0 {
		t.Fatalf("skipped question: want times_asked=1 skip_rate=1.0, got %+v", perfSkipped)
	}
	if perfSkipped.AvgScore == nil || *perfSkipped.AvgScore != 0 {
		t.Fatalf("skipped question: want avg_score=0, got %+v", perfSkipped.AvgScore)
	}

	// Question 2: asked once and answered (even with score 0, signal_source = 'model') -> SkipRate = 0.0 (0%).
	qZero := mustCreate(t, ctx, core, owner, "Explain MVCC in PostgreSQL")
	cqZero := add("core_questions", "jd_id, content, source_bank_question_id", "$2, 'Q2', $3", jd, qZero.ID)
	other := add("applications", "job_posting_id, candidate_id, status", "$2, $3, 'interviewed'", posting, seedUser(t, ctx, pool, "candidate"))
	iv2 := add("interviews", "type, application_id, completed_at, evaluation_status", "'recruitment', $2, now(), 'completed'", other)
	exec(`INSERT INTO public.interview_questions (interview_id, position, core_question_id, spoken_text, asked_at, score, signal, signal_source)
	      VALUES ($1, 1, $2, 'Q', now(), 0, 'weak', 'model')`, iv2, cqZero)
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM public.interview_questions WHERE interview_id = $1`, iv2)
	})

	perfZero, err := svc.Performance(ctx, owner, "recruiter", qZero.ID)
	if err != nil {
		t.Fatal(err)
	}
	if perfZero.TimesAsked != 1 || perfZero.SkipRate == nil || *perfZero.SkipRate != 0.0 {
		t.Fatalf("answered 0-score question: want times_asked=1 skip_rate=0.0, got %+v", perfZero)
	}
}

func TestRecruiterTopLevelCustomTopics(t *testing.T) {
	ctx, pool, _, core := setup(t)
	ownerA := seedUser(t, ctx, pool, "recruiter")
	ownerB := seedUser(t, ctx, pool, "recruiter")

	// Create top-level custom topic (depth 1).
	rootName := "Custom Root " + uuid.NewString()[:8]
	root, err := core.CreateCustomSubtopic(ctx, ownerA, "recruiter", nil, rootName)
	if err != nil {
		t.Fatalf("create root topic: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM public.question_topics WHERE owner_id = $1`, ownerA)
	})
	if root.ParentID != nil || root.Depth != 1 || !root.IsCustom {
		t.Fatalf("want depth=1 custom root, got %+v", root)
	}

	// Duplicate own root is rejected.
	if _, err := core.CreateCustomSubtopic(ctx, ownerA, "recruiter", nil, rootName); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("duplicate own root must fail validation, got %v", err)
	}

	// Duplicate system root is rejected.
	var sysName string
	if err := pool.QueryRow(ctx, `SELECT name FROM public.question_topics WHERE owner_id IS NULL AND depth = 1 LIMIT 1`).Scan(&sysName); err == nil && sysName != "" {
		if _, err := core.CreateCustomSubtopic(ctx, ownerA, "recruiter", nil, sysName); !apperror.IsCode(err, apperror.CodeValidation) {
			t.Fatalf("duplicate system root %q must fail validation, got %v", sysName, err)
		}
	}

	// Nest down to depth 8; depth 9 must be rejected.
	parent := root.ID
	for depth := int16(2); depth <= 8; depth++ {
		child, err := core.CreateCustomSubtopic(ctx, ownerA, "recruiter", &parent, fmt.Sprintf("Level %d", depth))
		if err != nil {
			t.Fatalf("create depth %d: %v", depth, err)
		}
		if child.Depth != depth {
			t.Fatalf("want depth %d, got %d", depth, child.Depth)
		}
		parent = child.ID
	}
	if _, err := core.CreateCustomSubtopic(ctx, ownerA, "recruiter", &parent, "Level 9"); !apperror.IsCode(err, apperror.CodeQuestionTopicDepthLimit) {
		t.Fatalf("depth 9 must be refused with depth limit, got %v", err)
	}

	// Another recruiter must not see ownerA's custom top-level topic.
	otherTopics, err := core.ListTopics(ctx, ownerB, "recruiter")
	if err != nil {
		t.Fatal(err)
	}
	for _, topic := range otherTopics {
		if topic.ID == root.ID {
			t.Fatalf("recruiter B should not see recruiter A's custom root topic")
		}
	}
}
