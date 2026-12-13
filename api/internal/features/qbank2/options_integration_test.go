//go:build integration

package qbank2_test

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	rbdomain "github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func strp(s string) *string { return &s }

func optionByKey(list []qbank2.Option, key string) (qbank2.Option, bool) {
	for _, o := range list {
		if o.Key == key {
			return o, true
		}
	}
	return qbank2.Option{}, false
}

func listKind(t *testing.T, ctx context.Context, svc *qbank2.Service, owner uuid.UUID, kind string) []qbank2.Option {
	t.Helper()
	sets, err := svc.ListOptionSets(ctx, owner, "recruiter")
	if err != nil {
		t.Fatal(err)
	}
	return sets[kind]
}

func freshQuestion(t *testing.T, ctx context.Context, svc *qbank2.Service, core interface {
	Create(context.Context, uuid.UUID, string, rbdomain.CreateInput) (rbdomain.Question, error)
}, owner uuid.UUID, text string) qbank2.WorkItem {
	t.Helper()
	q, err := core.Create(ctx, owner, "recruiter", rbdomain.CreateInput{Content: text})
	if err != nil {
		t.Fatal(err)
	}
	item, err := svc.Get(ctx, owner, "recruiter", q.ID.String())
	if err != nil {
		t.Fatal(err)
	}
	return item
}

// QB2-O01: every account starts with the built-in values of each list.
func TestOptionSetsStartWithBuiltIns(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	sets, err := svc.ListOptionSets(ctx, owner, "recruiter")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]int{qbank2.KindStatus: 3, qbank2.KindDifficulty: 3, qbank2.KindQuestionType: 6, qbank2.KindArchiveReason: 5}
	for kind, n := range want {
		if len(sets[kind]) != n {
			t.Errorf("%s: %d values, want %d", kind, len(sets[kind]), n)
		}
		for _, o := range sets[kind] {
			if !o.System || o.Customized || o.Hidden || o.Usage != 0 {
				t.Errorf("%s/%s should be an untouched built-in: %+v", kind, o.Key, o)
			}
		}
	}
	if len(sets[qbank2.KindSeniority]) < 5 {
		t.Errorf("seniority: %d levels, want the 5 system levels", len(sets[qbank2.KindSeniority]))
	}
	if err := func() error { _, e := svc.ListOptionSets(ctx, owner, "admin"); return e }(); !apperror.IsCode(err, apperror.CodeForbidden) {
		t.Errorf("non-recruiter must be refused, got %v", err)
	}
}

// QB2-O02: add, rename, recolour, describe, hide and reset a value; names are unique per list.
func TestCustomOptionLifecycle(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")

	exp, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, qbank2.OptionInput{Name: "  Expert  ", Color: "#7C3AED", Description: strp("Staff-level depth")})
	if err != nil {
		t.Fatal(err)
	}
	if exp.Key != "expert" || exp.Name != "Expert" || exp.Color != "#7c3aed" || exp.System || exp.Description == nil {
		t.Fatalf("created option: %+v", exp)
	}
	// Same name in any case, or the name of a built-in, is a conflict.
	for _, name := range []string{"expert", "EXPERT", "Easy", " easy "} {
		if _, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, qbank2.OptionInput{Name: name}); !apperror.IsCode(err, apperror.CodeQuestionBankLabelExists) {
			t.Errorf("%q: want name conflict, got %v", name, err)
		}
	}
	// Different names with the same slug get distinct keys.
	a, _ := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, qbank2.OptionInput{Name: "Extra hard!"})
	b, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, qbank2.OptionInput{Name: "Extra hard?"})
	if err != nil || a.Key != "extra_hard" || b.Key != "extra_hard_2" {
		t.Fatalf("slug collision: %v %q %q", err, a.Key, b.Key)
	}
	// Default colour is assigned when none is chosen.
	if a.Color == "" {
		t.Error("a custom value must get a colour")
	}
	// Bad input.
	for name, in := range map[string]qbank2.OptionInput{
		"empty name": {Name: "   "},
		"long name":  {Name: strings.Repeat("x", 41)},
		"bad colour": {Name: "Fine", Color: "red"},
		"long desc":  {Name: "Fine", Description: strp(strings.Repeat("d", 201))},
	} {
		if _, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, in); !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("%s: want validation error, got %v", name, err)
		}
	}
	if _, err := svc.CreateOption(ctx, owner, "recruiter", "nonsense", qbank2.OptionInput{Name: "X"}); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("unknown list: %v", err)
	}

	// Rename + recolour + describe a custom value.
	up, err := svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "expert", qbank2.OptionPatch{Name: strp("Staff"), Color: strp("#112233"), SetDescription: true, Description: strp("Senior+")})
	if err != nil || up.Name != "Staff" || up.Key != "expert" || up.Color != "#112233" {
		t.Fatalf("update: %v %+v", err, up)
	}
	if _, err := svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "expert", qbank2.OptionPatch{Name: strp("easy")}); !apperror.IsCode(err, apperror.CodeQuestionBankLabelExists) {
		t.Errorf("rename onto a built-in name: %v", err)
	}
	// Renaming to its own name in a different case is fine.
	if _, err := svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "expert", qbank2.OptionPatch{Name: strp("STAFF")}); err != nil {
		t.Errorf("case-only rename: %v", err)
	}
	// Clear the description.
	up, err = svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "expert", qbank2.OptionPatch{SetDescription: true})
	if err != nil || up.Description != nil {
		t.Errorf("clear description: %v %+v", err, up)
	}
	if _, err := svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "expert", qbank2.OptionPatch{}); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("empty patch: %v", err)
	}
	if _, err := svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "ghost", qbank2.OptionPatch{Name: strp("X")}); err == nil {
		t.Error("unknown key accepted")
	}

	// Built-in: rename, recolour, hide, then reset.
	up, err = svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "easy", qbank2.OptionPatch{Name: strp("Beginner"), Color: strp("#0ea5e9"), Hidden: boolp(true)})
	if err != nil || !up.System || !up.Customized || up.Name != "Beginner" || !up.Hidden || up.DefaultName != "Easy" {
		t.Fatalf("customise built-in: %v %+v", err, up)
	}
	got, _ := optionByKey(listKind(t, ctx, svc, owner, qbank2.KindDifficulty), "easy")
	if got.Name != "Beginner" || !got.Hidden || got.Color != "#0ea5e9" {
		t.Errorf("not persisted: %+v", got)
	}
	// The old name is free again; the new one is taken.
	if _, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, qbank2.OptionInput{Name: "Beginner"}); !apperror.IsCode(err, apperror.CodeQuestionBankLabelExists) {
		t.Errorf("renamed built-in's new name should be taken: %v", err)
	}
	if reset, err := svc.ResetOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "easy"); err != nil || reset.Name != "Easy" || reset.Hidden || reset.Customized {
		t.Fatalf("reset: %v %+v", err, reset)
	}
	if _, err := svc.ResetOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "expert"); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("resetting a custom value must be refused: %v", err)
	}
	// Colour "" restores the built-in default.
	if _, err := svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "hard", qbank2.OptionPatch{Color: strp("#000000")}); err != nil {
		t.Fatal(err)
	}
	up, err = svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "hard", qbank2.OptionPatch{Color: strp("")})
	if err != nil || up.Color != up.DefaultColor || up.Customized {
		t.Errorf("colour reset: %v %+v", err, up)
	}
}

func boolp(b bool) *bool { return &b }

// QB2-O03: a status can be renamed but never hidden or deleted; seniority and others can be hidden.
func TestStatusRules(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	if _, err := svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindStatus, "draft", qbank2.OptionPatch{Hidden: boolp(true)}); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("hiding a status: %v", err)
	}
	if _, err := svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindStatus, "draft", nil); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("deleting a built-in status: %v", err)
	}
	up, err := svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindStatus, "draft", qbank2.OptionPatch{Name: strp("Work in progress")})
	if err != nil || up.Name != "Work in progress" {
		t.Fatalf("rename built-in status: %v %+v", err, up)
	}
	for _, reserved := range []string{"Active", "All", "None", "Auto"} {
		o, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindStatus, qbank2.OptionInput{Name: reserved})
		if err != nil {
			t.Fatalf("%s: %v", reserved, err)
		}
		if o.Key == strings.ToLower(reserved) {
			t.Errorf("custom status took the reserved key %q", o.Key)
		}
	}
}

// QB2-O04: custom statuses on questions: set, filter, count, history, clear, archive wins, delete with move.
func TestCustomStatusWorkflow(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	review, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindStatus, qbank2.OptionInput{Name: "In review"})
	if err != nil {
		t.Fatal(err)
	}
	blocked, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindStatus, qbank2.OptionInput{Name: "Blocked"})
	if err != nil {
		t.Fatal(err)
	}
	q1 := freshQuestion(t, ctx, svc, core, owner, "What is the difference between a mutex and a semaphore?")
	q2 := freshQuestion(t, ctx, svc, core, owner, "How does a B-tree index speed up range queries?")
	q3 := freshQuestion(t, ctx, svc, core, owner, "Explain eventual consistency to a product manager")
	if q1.Status != qbank2.StatusDraft || q1.StatusKey != nil {
		t.Fatalf("a new question is an automatic draft: %+v", q1)
	}

	set := func(q qbank2.WorkItem, key *string) (qbank2.WorkItem, error) {
		return svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, SetStatus: true, StatusKey: key})
	}
	q1, err = set(q1, &review.Key)
	if err != nil || q1.Status != "in_review" || q1.StatusKey == nil || *q1.StatusKey != "in_review" {
		t.Fatalf("set custom status: %v %+v", err, q1)
	}
	q2, err = set(q2, &review.Key)
	if err != nil {
		t.Fatal(err)
	}
	q3, err = set(q3, &blocked.Key)
	if err != nil {
		t.Fatal(err)
	}
	// Invalid statuses: a built-in cannot be stored, an unknown one neither.
	for _, bad := range []string{"ready", "draft", "archived", "ghost", ""} {
		bad := bad
		if _, err := set(q1, &bad); !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("status %q: want validation error, got %v", bad, err)
		}
	}

	filter := func(op string, vals ...string) []qbank2.WorkItem {
		res, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "status", Op: op, Values: vals}})
		if err != nil {
			t.Fatalf("status %s %v: %v", op, vals, err)
		}
		return res.Items
	}
	if got := filter("in", "in_review"); len(got) != 2 {
		t.Errorf("in_review: %d items", len(got))
	}
	if got := filter("in", "draft"); len(got) != 0 {
		t.Errorf("a question with a custom status is not a draft: %d", len(got))
	}
	if got := filter("not_in", "in_review"); len(got) != 1 || got[0].ID != q3.ID {
		t.Errorf("not in review: %+v", got)
	}
	if got := filter("in", "in_review", "blocked"); len(got) != 3 {
		t.Errorf("two custom statuses: %d", len(got))
	}
	// RQL accepts the status by key and by display name.
	for _, q := range []string{`status = in_review`, `status = "In review"`, `status in ("in review", blocked)`} {
		parsed, err := svc.ParseRQL(ctx, owner, "recruiter", q)
		if err != nil {
			t.Errorf("rql %q: %v", q, err)
			continue
		}
		if res, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: parsed.Filter}); err != nil || len(res.Items) < 2 {
			t.Errorf("rql %q: %v %d", q, err, len(res.Items))
		}
	}

	res, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if res.Counts["in_review"] != 2 || res.Counts["blocked"] != 1 || res.Counts["draft"] != 0 || res.Counts["active"] != 3 {
		t.Errorf("counts: %+v", res.Counts)
	}
	facet, err := svc.Options(ctx, owner, "recruiter", "status", "", qbank2.Node{})
	if err != nil {
		t.Fatal(err)
	}
	counts := map[string]int64{}
	for _, o := range facet.Options {
		counts[o.ID] = o.Count
		if o.Color == "" {
			t.Errorf("status facet %s has no colour", o.ID)
		}
	}
	if counts["in_review"] != 2 || counts["blocked"] != 1 || len(facet.Options) != 5 {
		t.Errorf("status facet: %+v", facet.Options)
	}

	// History records the change.
	events, err := svc.Events(ctx, owner, "recruiter", q1.ID)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, e := range events {
		if e.Field != nil && *e.Field == "status_key" {
			found = true
		}
	}
	if !found {
		t.Errorf("status change missing from the activity log: %+v", events)
	}

	// Usage is reported per status.
	rv, _ := optionByKey(listKind(t, ctx, svc, owner, qbank2.KindStatus), "in_review")
	if rv.Usage != 2 {
		t.Errorf("usage: %d", rv.Usage)
	}

	// Clearing returns the question to its automatic status.
	q2, err = set(q2, nil)
	if err != nil || q2.Status != qbank2.StatusDraft || q2.StatusKey != nil {
		t.Fatalf("clear status: %v %+v", err, q2)
	}

	// Archiving wins over a custom status; the status is kept for the restore.
	reason := "outdated"
	archived, err := svc.Patch(ctx, owner, "recruiter", q1.ID, qbank2.PatchInput{ExpectedUpdatedAt: q1.UpdatedAt, IsActive: boolp(false), ArchiveReason: &reason})
	if err != nil || archived.Status != qbank2.StatusArchived {
		t.Fatalf("archive: %v %+v", err, archived)
	}
	if _, err := svc.Patch(ctx, owner, "recruiter", q1.ID, qbank2.PatchInput{ExpectedUpdatedAt: archived.UpdatedAt, SetStatus: true, StatusKey: &review.Key}); !apperror.IsCode(err, apperror.CodeQuestionBankArchived) {
		t.Errorf("setting a status on an archived question: %v", err)
	}
	if out, err := svc.BulkRestore(ctx, owner, "recruiter", []qbank2.BulkItem{{ID: q1.ID}}); err != nil || out.Items[0].Outcome != "restored" {
		t.Fatalf("restore: %v %+v", err, out)
	}
	restored, _ := svc.Get(ctx, owner, "recruiter", q1.ID.String())
	if restored.Status != "in_review" {
		t.Errorf("restored question lost its status: %+v", restored.Status)
	}

	// Deleting a status moves its questions to another custom status.
	moved, err := svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindStatus, "blocked", &review.Key)
	if err != nil || moved != 1 {
		t.Fatalf("delete with move: %v %d", err, moved)
	}
	if again, _ := svc.Get(ctx, owner, "recruiter", q3.ID.String()); again.Status != "in_review" {
		t.Errorf("question not moved: %s", again.Status)
	}
	// Deleting without a replacement hands the questions back to automatic.
	moved, err = svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindStatus, "in_review", nil)
	if err != nil || moved != 2 {
		t.Fatalf("delete with clear: %v %d", err, moved)
	}
	for _, q := range []qbank2.WorkItem{q1, q3} {
		again, _ := svc.Get(ctx, owner, "recruiter", q.ID.String())
		if again.Status != qbank2.StatusDraft || again.StatusKey != nil {
			t.Errorf("%s should be an automatic draft again: %+v", q.Key, again.Status)
		}
	}
	// The deleted status can no longer be used or filtered on.
	if _, err := set(q1, &review.Key); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("deleted status still assignable: %v", err)
	}
	if _, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "status", Op: "in", Values: []string{"in_review"}}}); !apperror.IsCode(err, apperror.CodeQuestionBankFilterInvalid) {
		t.Errorf("filter on a deleted status: %v", err)
	}
}

// QB2-O05: a "ready" question keeps its Ready status unless a custom one is chosen, and stays importable.
func TestReadyQuestionWithCustomStatus(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	var rubric uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id FROM public.rubrics WHERE scope = 'system' AND is_active LIMIT 1`).Scan(&rubric); err != nil {
		t.Skip("no system scoring guide in this database")
	}
	q := freshQuestion(t, ctx, svc, core, owner, "Describe how you would shard a write-heavy table")
	answer := "Pick a shard key with even distribution, route by hash, rebalance with consistent hashing and keep cross-shard queries rare."
	q, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, SetExpectedAnswer: true, ExpectedAnswer: &answer, SetRubric: true, RubricID: &rubric})
	if err != nil || q.Status != qbank2.StatusReady || !q.ReadyForImport {
		t.Fatalf("make ready: %v %+v", err, q)
	}
	st, _ := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindStatus, qbank2.OptionInput{Name: "Approved by lead"})
	q, err = svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, SetStatus: true, StatusKey: &st.Key})
	if err != nil || q.Status != "approved_by_lead" || !q.ReadyForImport {
		t.Fatalf("custom status on a ready question: %v %+v", err, q)
	}
	res, _ := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "status", Op: "in", Values: []string{"ready"}}})
	if len(res.Items) != 0 {
		t.Errorf("a question with a custom status is not listed as Ready: %d", len(res.Items))
	}
	if res.Counts["ready"] != 0 || res.Counts["approved_by_lead"] != 1 {
		t.Errorf("counts: %+v", res.Counts)
	}
	q, err = svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, SetStatus: true, StatusKey: nil})
	if err != nil || q.Status != qbank2.StatusReady {
		t.Fatalf("clearing returns to ready: %v %+v", err, q)
	}
}

// QB2-O06: custom difficulty and question type: usable on questions, filters, facets; delete moves or clears.
func TestCustomDifficultyAndTypeOnQuestions(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	exp, _ := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, qbank2.OptionInput{Name: "Expert", Color: "#7c3aed"})
	cs, _ := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindQuestionType, qbank2.OptionInput{Name: "Case study"})
	if exp.Key != "expert" || cs.Key != "case_study" {
		t.Fatalf("keys: %q %q", exp.Key, cs.Key)
	}

	q1 := freshQuestion(t, ctx, svc, core, owner, "Design a rate limiter for a multi-tenant API")
	q2 := freshQuestion(t, ctx, svc, core, owner, "Explain how a write-ahead log guarantees durability")
	q1, err := svc.Patch(ctx, owner, "recruiter", q1.ID, qbank2.PatchInput{ExpectedUpdatedAt: q1.UpdatedAt, SetDifficulty: true, Difficulty: &exp.Key, SetQuestionType: true, QuestionType: &cs.Key})
	if err != nil || q1.Difficulty == nil || *q1.Difficulty != "expert" || *q1.QuestionType != "case_study" {
		t.Fatalf("assign custom values: %v %+v", err, q1)
	}
	bad := "insane"
	if _, err := svc.Patch(ctx, owner, "recruiter", q2.ID, qbank2.PatchInput{ExpectedUpdatedAt: q2.UpdatedAt, SetDifficulty: true, Difficulty: &bad}); err == nil {
		t.Error("unknown difficulty accepted")
	}
	// Another account cannot use these values.
	other := seedUser(t, ctx, pool, "recruiter")
	oq := freshQuestion(t, ctx, svc, core, other, "What does the CAP theorem really say?")
	if _, err := svc.Patch(ctx, other, "recruiter", oq.ID, qbank2.PatchInput{ExpectedUpdatedAt: oq.UpdatedAt, SetDifficulty: true, Difficulty: &exp.Key}); err == nil {
		t.Error("another account's custom difficulty accepted")
	}
	if _, err := svc.SearchItems(ctx, other, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "difficulty", Op: "in", Values: []string{"expert"}}}); !apperror.IsCode(err, apperror.CodeQuestionBankFilterInvalid) {
		t.Errorf("another account's filter value: %v", err)
	}

	// Filters: by key, and RQL by display name.
	res, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "difficulty", Op: "in", Values: []string{"expert"}}})
	if err != nil || len(res.Items) != 1 || res.Items[0].ID != q1.ID {
		t.Fatalf("filter: %v %+v", err, res)
	}
	parsed, err := svc.ParseRQL(ctx, owner, "recruiter", `difficulty = Expert AND question_type = "Case study"`)
	if err != nil {
		t.Fatalf("rql: %v", err)
	}
	if res, err = svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: parsed.Filter}); err != nil || len(res.Items) != 1 {
		t.Fatalf("rql search: %v %+v", err, res)
	}
	// The facet lists every value in configured order, with colours and counts.
	facet, err := svc.Options(ctx, owner, "recruiter", "difficulty", "", qbank2.Node{})
	if err != nil || len(facet.Options) != 4 || facet.Options[3].ID != "expert" || facet.Options[3].Count != 1 || facet.Options[3].Color != "#7c3aed" {
		t.Fatalf("facet: %v %+v", err, facet.Options)
	}

	// Bulk edit sets both for several questions at once.
	out, err := svc.BulkEdit(ctx, owner, "recruiter", qbank2.BulkEditInput{
		Items:         []qbank2.BulkItem{{ID: q2.ID}},
		SetDifficulty: true, Difficulty: &exp.Key, SetQuestionType: true, QuestionType: &cs.Key,
	})
	if err != nil || out.Items[0].Outcome != "updated" {
		t.Fatalf("bulk edit: %v %+v", err, out)
	}
	usage, _ := optionByKey(listKind(t, ctx, svc, owner, qbank2.KindDifficulty), "expert")
	if usage.Usage != 2 {
		t.Errorf("usage: %d", usage.Usage)
	}

	// Delete: refused for a built-in, bad replacement refused, then move one and clear the rest.
	if _, err := svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "easy", nil); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("deleting a built-in: %v", err)
	}
	if _, err := svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "expert", strp("ghost")); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("unknown replacement: %v", err)
	}
	if _, err := svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "expert", strp("expert")); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("replacing with itself: %v", err)
	}
	moved, err := svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "expert", strp("hard"))
	if err != nil || moved != 2 {
		t.Fatalf("delete with move: %v %d", err, moved)
	}
	if again, _ := svc.Get(ctx, owner, "recruiter", q1.ID.String()); again.Difficulty == nil || *again.Difficulty != "hard" {
		t.Errorf("not moved: %+v", again.Difficulty)
	}
	moved, err = svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindQuestionType, "case_study", nil)
	if err != nil || moved != 2 {
		t.Fatalf("delete with clear: %v %d", err, moved)
	}
	if again, _ := svc.Get(ctx, owner, "recruiter", q1.ID.String()); again.QuestionType != nil {
		t.Errorf("not cleared: %v", *again.QuestionType)
	}
	if _, ok := optionByKey(listKind(t, ctx, svc, owner, qbank2.KindDifficulty), "expert"); ok {
		t.Error("deleted value still listed")
	}
	// A deleted key can be created again and gets the same key.
	again, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, qbank2.OptionInput{Name: "Expert"})
	if err != nil || again.Key != "expert" {
		t.Errorf("re-create: %v %+v", err, again)
	}
}

// QB2-O07: a hidden built-in disappears from pickers but stays valid for questions that hold it and for AI results.
func TestHiddenBuiltInStaysValid(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	q := freshQuestion(t, ctx, svc, core, owner, "How do you handle a hot partition in Kafka?")
	hard := "hard"
	q, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, SetDifficulty: true, Difficulty: &hard})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "hard", qbank2.OptionPatch{Hidden: boolp(true)}); err != nil {
		t.Fatal(err)
	}
	// The field's picker options drop the hidden value; the facet keeps it while questions use it.
	fields, err := svc.Fields(ctx, owner, "recruiter")
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range fields {
		if f.Key == "difficulty" {
			for _, o := range f.Options {
				if o.ID == "hard" {
					t.Error("hidden value offered by the field picker")
				}
			}
		}
	}
	facet, _ := svc.Options(ctx, owner, "recruiter", "difficulty", "", qbank2.Node{})
	var hardCount int64 = -1
	for _, o := range facet.Options {
		if o.ID == "hard" {
			hardCount = o.Count
		}
	}
	if hardCount != 1 {
		t.Errorf("a hidden value that questions still hold must stay in the facet: %d", hardCount)
	}
	// Filtering by it still works, and so does editing other fields of that question.
	if res, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "difficulty", Op: "in", Values: []string{"hard"}}}); err != nil || len(res.Items) != 1 {
		t.Errorf("filter on hidden value: %v %+v", err, res)
	}
	notes := "still editable"
	if _, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, SetNotes: true, Notes: &notes}); err != nil {
		t.Errorf("editing a question that holds a hidden value: %v", err)
	}
	// With no question holding it, the hidden value drops out of the facet.
	cur, _ := svc.Get(ctx, owner, "recruiter", q.ID.String())
	if _, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: cur.UpdatedAt, SetDifficulty: true, Difficulty: nil}); err != nil {
		t.Fatalf("clear difficulty: %v", err)
	}
	facet, _ = svc.Options(ctx, owner, "recruiter", "difficulty", "", qbank2.Node{})
	for _, o := range facet.Options {
		if o.ID == "hard" {
			t.Error("an unused hidden value is still listed in the facet")
		}
	}
}

// QB2-O08: custom seniority levels are private to the account and usable on questions.
func TestCustomSeniorityIsPrivate(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	other := seedUser(t, ctx, pool, "recruiter")

	staff, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindSeniority, qbank2.OptionInput{Name: "Staff engineer"})
	if err != nil {
		t.Fatal(err)
	}
	levelID, err := uuid.Parse(staff.Key)
	if err != nil {
		t.Fatalf("a custom level's key is its id: %q", staff.Key)
	}
	// The system level names are reserved, even when a built-in was renamed on screen.
	if _, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindSeniority, qbank2.OptionInput{Name: "Senior"}); !apperror.IsCode(err, apperror.CodeQuestionBankLabelExists) {
		t.Errorf("custom level named like a system level: %v", err)
	}
	var seniorKey string
	for _, o := range listKind(t, ctx, svc, owner, qbank2.KindSeniority) {
		if strings.EqualFold(o.DefaultName, "senior") {
			seniorKey = o.Key
		}
	}
	if seniorKey == "" {
		t.Skip("system level 'senior' is not seeded")
	}
	if _, err := svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindSeniority, seniorKey, qbank2.OptionPatch{Name: strp("Principal")}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindSeniority, qbank2.OptionInput{Name: "senior"}); err == nil {
		t.Error("the real name of a renamed system level must stay reserved")
	}

	// Private to its owner.
	if _, ok := optionByKey(listKind(t, ctx, svc, other, qbank2.KindSeniority), staff.Key); ok {
		t.Error("another account sees a custom level")
	}
	if _, err := svc.UpdateOption(ctx, other, "recruiter", qbank2.KindSeniority, staff.Key, qbank2.OptionPatch{Name: strp("Mine")}); err == nil {
		t.Error("another account renamed a custom level")
	}
	if _, err := svc.DeleteOption(ctx, other, "recruiter", qbank2.KindSeniority, staff.Key, nil); err == nil {
		t.Error("another account deleted a custom level")
	}
	// Both accounts can have a custom level with the same name.
	if _, err := svc.CreateOption(ctx, other, "recruiter", qbank2.KindSeniority, qbank2.OptionInput{Name: "Staff engineer"}); err != nil {
		t.Errorf("the same name in another account: %v", err)
	}

	// Use it on a question: only the owner can; it shows by name and filters.
	q := freshQuestion(t, ctx, svc, core, owner, "How do you drive a cross-team technical decision?")
	oq := freshQuestion(t, ctx, svc, core, other, "What makes a design doc useful?")
	q, err = svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, SetLevel: true, LevelID: &levelID})
	if err != nil || q.LevelName == nil || *q.LevelName != "Staff engineer" {
		t.Fatalf("assign custom level: %v %+v", err, q)
	}
	if _, err := svc.Patch(ctx, other, "recruiter", oq.ID, qbank2.PatchInput{ExpectedUpdatedAt: oq.UpdatedAt, SetLevel: true, LevelID: &levelID}); err == nil {
		t.Error("another account assigned a level it does not own")
	}
	if res, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "level", Op: "in", Values: []string{staff.Key}}}); err != nil || len(res.Items) != 1 {
		t.Errorf("filter by custom level: %v %+v", err, res)
	}
	if _, err := svc.SearchItems(ctx, other, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "level", Op: "in", Values: []string{staff.Key}}}); !apperror.IsCode(err, apperror.CodeQuestionBankFilterInvalid) {
		t.Errorf("another account filtering by a level it does not own: %v", err)
	}
	parsed, err := svc.ParseRQL(ctx, owner, "recruiter", `level = "Staff engineer"`)
	if err != nil {
		t.Fatalf("rql by display name: %v", err)
	}
	if res, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: parsed.Filter}); err != nil || len(res.Items) != 1 {
		t.Errorf("rql: %v %+v", err, res)
	}
	facet, _ := svc.Options(ctx, owner, "recruiter", "level", "", qbank2.Node{})
	var staffCount int64 = -1
	var renamed bool
	for _, o := range facet.Options {
		if o.ID == staff.Key {
			staffCount = o.Count
		}
		if o.Label == "Principal" {
			renamed = true
		}
	}
	if staffCount != 1 || !renamed {
		t.Errorf("level facet: count=%d renamed=%v %+v", staffCount, renamed, facet.Options)
	}

	// Renaming a custom level keeps the question linked; deleting moves it to a system level.
	if _, err := svc.UpdateOption(ctx, owner, "recruiter", qbank2.KindSeniority, staff.Key, qbank2.OptionPatch{Name: strp("Staff")}); err != nil {
		t.Fatal(err)
	}
	if again, _ := svc.Get(ctx, owner, "recruiter", q.ID.String()); again.LevelName == nil || *again.LevelName != "Staff" {
		t.Errorf("rename not reflected on the question: %+v", again.LevelName)
	}
	moved, err := svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindSeniority, staff.Key, &seniorKey)
	if err != nil || moved != 1 {
		t.Fatalf("delete level: %v %d", err, moved)
	}
	again, _ := svc.Get(ctx, owner, "recruiter", q.ID.String())
	if again.LevelID == nil || again.LevelID.String() != seniorKey {
		t.Errorf("question not moved to the replacement level: %+v", again.LevelID)
	}
	var left int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM public.levels WHERE id = $1`, levelID).Scan(&left)
	if left != 0 {
		t.Error("the level row survived its deletion")
	}
}

// QB2-O09: archive reasons are configurable and validated against the account's list.
func TestArchiveReasons(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	policy, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindArchiveReason, qbank2.OptionInput{Name: "Policy change"})
	if err != nil {
		t.Fatal(err)
	}
	q := freshQuestion(t, ctx, svc, core, owner, "Describe a time you pushed back on a deadline")
	bogus := "made_up"
	if _, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, IsActive: boolp(false), ArchiveReason: &bogus}); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("unknown reason: %v", err)
	}
	archived, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, IsActive: boolp(false), ArchiveReason: &policy.Key})
	if err != nil || archived.ArchiveReason == nil || *archived.ArchiveReason != "policy_change" {
		t.Fatalf("archive with custom reason: %v %+v", err, archived)
	}
	reason, _ := optionByKey(listKind(t, ctx, svc, owner, qbank2.KindArchiveReason), "policy_change")
	if reason.Usage != 1 {
		t.Errorf("usage: %d", reason.Usage)
	}
	// Bulk archive validates too.
	q2 := freshQuestion(t, ctx, svc, core, owner, "What would you do on your first week as a tech lead?")
	if out, err := svc.BulkArchive(ctx, owner, "recruiter", []qbank2.BulkItem{{ID: q2.ID}}, &policy.Key, nil); err != nil || out.Items[0].Outcome != "archived" {
		t.Errorf("bulk archive with custom reason: %v %+v", err, out)
	}
	// Another account's reason key is not valid here.
	other := seedUser(t, ctx, pool, "recruiter")
	oq := freshQuestion(t, ctx, svc, core, other, "Explain idempotency keys")
	if _, err := svc.Patch(ctx, other, "recruiter", oq.ID, qbank2.PatchInput{ExpectedUpdatedAt: oq.UpdatedAt, IsActive: boolp(false), ArchiveReason: &policy.Key}); err == nil {
		t.Error("another account's archive reason accepted")
	}
	// Deleting a reason re-labels archived questions.
	moved, err := svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindArchiveReason, "policy_change", strp("other"))
	if err != nil || moved != 2 {
		t.Fatalf("delete reason: %v %d", err, moved)
	}
	if again, _ := svc.Get(ctx, owner, "recruiter", q.ID.String()); again.ArchiveReason == nil || *again.ArchiveReason != "other" || again.Status != qbank2.StatusArchived {
		t.Errorf("archived question after reason delete: %+v", again)
	}
}

// QB2-O10: the order of a list is stored and survives renames.
func TestReorderOptions(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	exp, _ := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, qbank2.OptionInput{Name: "Expert"})
	list, err := svc.ReorderOptions(ctx, owner, "recruiter", qbank2.KindDifficulty, []string{exp.Key, "hard", "medium", "easy"})
	if err != nil {
		t.Fatal(err)
	}
	keys := func(l []qbank2.Option) string {
		out := make([]string, len(l))
		for i, o := range l {
			out[i] = o.Key
		}
		return strings.Join(out, ",")
	}
	if keys(list) != "expert,hard,medium,easy" {
		t.Fatalf("order: %s", keys(list))
	}
	if got := keys(listKind(t, ctx, svc, owner, qbank2.KindDifficulty)); got != "expert,hard,medium,easy" {
		t.Errorf("not persisted: %s", got)
	}
	// Reordering alone does not mark a built-in as customised.
	if h, _ := optionByKey(list, "hard"); h.Customized {
		t.Error("reorder marked a built-in as customised")
	}
	// A partial list keeps unknown ones at the end; unknown and repeated keys are refused.
	list, err = svc.ReorderOptions(ctx, owner, "recruiter", qbank2.KindDifficulty, []string{"easy"})
	if err != nil || keys(list) != "easy,expert,hard,medium" {
		t.Errorf("partial reorder: %v %s", err, keys(list))
	}
	if _, err := svc.ReorderOptions(ctx, owner, "recruiter", qbank2.KindDifficulty, []string{"nope"}); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("unknown key: %v", err)
	}
	if _, err := svc.ReorderOptions(ctx, owner, "recruiter", qbank2.KindDifficulty, []string{"easy", "easy"}); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("repeated key: %v", err)
	}
	// A value added after a reorder goes to the end.
	later, _ := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, qbank2.OptionInput{Name: "Brutal"})
	l := listKind(t, ctx, svc, owner, qbank2.KindDifficulty)
	if l[len(l)-1].Key != later.Key {
		t.Errorf("new value not last: %s", keys(l))
	}
	// Reset puts a built-in back to its default place.
	if _, err := svc.ResetOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "easy"); err != nil {
		t.Fatal(err)
	}
	if e, _ := optionByKey(listKind(t, ctx, svc, owner, qbank2.KindDifficulty), "easy"); e.Position != 0 {
		t.Errorf("reset kept the position: %d", e.Position)
	}
}

// QB2-O11: the plan limit on custom values per list.
func TestCustomOptionLimit(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	var limit int64
	if err := pool.QueryRow(ctx, `SELECT (system_default #>> '{}')::bigint FROM public.entitlement_definitions WHERE key = 'qbank.max_custom_options'`).Scan(&limit); err != nil {
		t.Fatal(err)
	}
	for i := int64(0); i < limit; i++ {
		if _, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindQuestionType, qbank2.OptionInput{Name: fmt.Sprintf("Type %d", i)}); err != nil {
			t.Fatalf("value %d of %d: %v", i+1, limit, err)
		}
	}
	// Creating custom values is not capped: one more than the old limit still works.
	if _, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindQuestionType, qbank2.OptionInput{Name: "No cap"}); err != nil {
		t.Fatalf("creating past the old limit: %v", err)
	}
	// Deleting one never blocks creating another.
	if _, err := svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindQuestionType, "type_0", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindQuestionType, qbank2.OptionInput{Name: "Now it fits"}); err != nil {
		t.Errorf("after delete: %v", err)
	}
}

// QB2-O12: preferences round-trip, validate references, and drop what was deleted.
func TestPreferences(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	p, err := svc.Preferences(ctx, owner, "recruiter")
	if err != nil {
		t.Fatal(err)
	}
	if p.View.PageSize != 25 || len(p.View.Columns) != 3 || p.Required == nil || p.Defaults.LabelIDs == nil {
		t.Fatalf("defaults: %+v", p)
	}
	exp, _ := svc.CreateOption(ctx, owner, "recruiter", qbank2.KindDifficulty, qbank2.OptionInput{Name: "Expert"})
	label, _ := svc.CreateLabel(ctx, owner, "recruiter", "Backend", "teal", nil)
	secs := int32(240)
	in := qbank2.Prefs{
		Defaults:     qbank2.PrefDefaults{Difficulty: &exp.Key, QuestionType: strp("practical"), LabelIDs: []string{label.ID.String()}, AnswerTime: &secs},
		Required:     []string{"difficulty", "labels"},
		View:         qbank2.PrefView{PageSize: 50, SortField: "created", SortDir: "asc", Columns: []string{"key", "status", "labels"}},
		FilterFields: qbank2.PrefFilterFields{Hidden: []string{"source"}, Order: []string{"difficulty", "status"}},
	}
	saved, err := svc.SetPreferences(ctx, owner, "recruiter", in)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := svc.Preferences(ctx, owner, "recruiter")
	if got.View.PageSize != 50 || got.Defaults.Difficulty == nil || *got.Defaults.Difficulty != "expert" || len(got.Required) != 2 || len(saved.Defaults.LabelIDs) != 1 {
		t.Fatalf("round trip: %+v", got)
	}
	// Strict on write.
	bad := in
	bad.Defaults.Difficulty = strp("ghost")
	if _, err := svc.SetPreferences(ctx, owner, "recruiter", bad); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("unknown default: %v", err)
	}
	bad = in
	bad.Defaults.LabelIDs = []string{uuid.NewString()}
	if _, err := svc.SetPreferences(ctx, owner, "recruiter", bad); err == nil {
		t.Error("unknown label accepted")
	}
	bad = in
	bad.Defaults.TopicID = strp(uuid.NewString())
	if _, err := svc.SetPreferences(ctx, owner, "recruiter", bad); err == nil {
		t.Error("unknown topic accepted")
	}
	bad = in
	bad.Defaults.TopicID = strp("not-a-uuid")
	if _, err := svc.SetPreferences(ctx, owner, "recruiter", bad); err == nil {
		t.Error("malformed topic accepted")
	}
	// A system topic is a valid default.
	var topic uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id FROM public.question_topics WHERE owner_id IS NULL LIMIT 1`).Scan(&topic); err == nil {
		ok := in
		ok.Defaults.TopicID = strp(topic.String())
		if _, err := svc.SetPreferences(ctx, owner, "recruiter", ok); err != nil {
			t.Errorf("system topic default: %v", err)
		}
	}
	// Lenient on read: deleting the option or label the defaults point at drops them.
	if _, err := svc.SetPreferences(ctx, owner, "recruiter", in); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.DeleteOption(ctx, owner, "recruiter", qbank2.KindDifficulty, "expert", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateLabel(ctx, owner, "recruiter", label.ID, qbank2.LabelInput{Archived: boolp(true)}); err != nil {
		t.Fatal(err)
	}
	after, err := svc.Preferences(ctx, owner, "recruiter")
	if err != nil {
		t.Fatal(err)
	}
	if after.Defaults.Difficulty != nil || len(after.Defaults.LabelIDs) != 0 || after.Defaults.QuestionType == nil {
		t.Errorf("stale defaults must be dropped, valid ones kept: %+v", after.Defaults)
	}
	// Preferences are private to the account.
	other := seedUser(t, ctx, pool, "recruiter")
	if op, _ := svc.Preferences(ctx, other, "recruiter"); op.View.PageSize != 25 || len(op.Required) != 0 {
		t.Errorf("another account sees these preferences: %+v", op)
	}
	// Saving preferences keeps the pinned fields next to them.
	if err := svc.SetPinnedFields(ctx, owner, "recruiter", []string{"status", "labels"}); err != nil {
		t.Fatal(err)
	}
	resave := in
	resave.Defaults.Difficulty, resave.Defaults.LabelIDs = nil, []string{}
	if _, err := svc.SetPreferences(ctx, owner, "recruiter", resave); err != nil {
		t.Fatal(err)
	}
	fields, _ := svc.Fields(ctx, owner, "recruiter")
	pinned := 0
	for _, f := range fields {
		if f.Pinned {
			pinned++
		}
	}
	if pinned != 2 {
		t.Errorf("saving preferences clobbered the pinned fields: %d", pinned)
	}
	if err := func() error { _, e := svc.SetPreferences(ctx, owner, "admin", in); return e }(); !apperror.IsCode(err, apperror.CodeForbidden) {
		t.Errorf("non-recruiter: %v", err)
	}
}

// QB2-O13: required fields are enforced when creating and when emptying a field.
func TestRequiredFields(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	if err := svc.CheckRequiredOnCreate(ctx, owner, map[string]bool{}); err != nil {
		t.Fatalf("nothing is required by default: %v", err)
	}
	if _, err := svc.SetPreferences(ctx, owner, "recruiter", qbank2.Prefs{Required: []string{"difficulty", "topic"}}); err != nil {
		t.Fatal(err)
	}
	err := svc.CheckRequiredOnCreate(ctx, owner, map[string]bool{"difficulty": true})
	if !apperror.IsCode(err, apperror.CodeQuestionBankFieldInvalid) {
		t.Fatalf("missing topic: %v", err)
	}
	if err := svc.CheckRequiredOnCreate(ctx, owner, map[string]bool{"difficulty": true, "topic": true}); err != nil {
		t.Errorf("everything present: %v", err)
	}
	// Editing: setting a value is fine, emptying a required one is refused, other fields are untouched.
	q := freshQuestion(t, ctx, svc, core, owner, "How do you roll back a bad migration safely?")
	easy := "easy"
	q, err = svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, SetDifficulty: true, Difficulty: &easy})
	if err != nil {
		t.Fatalf("setting a required field: %v", err)
	}
	if _, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, SetDifficulty: true}); !apperror.IsCode(err, apperror.CodeQuestionBankFieldInvalid) {
		t.Errorf("clearing a required field: %v", err)
	}
	notes := "ok"
	if _, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: q.UpdatedAt, SetNotes: true, Notes: &notes}); err != nil {
		t.Errorf("editing an unrelated field of a question that lacks the required topic: %v", err)
	}
	// A required field is not blocked from changing value.
	hard := "hard"
	cur0, _ := svc.Get(ctx, owner, "recruiter", q.ID.String())
	if _, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: cur0.UpdatedAt, SetDifficulty: true, Difficulty: &hard}); err != nil {
		t.Errorf("changing a required value: %v", err)
	}
	// Required labels: removing the last label is refused.
	if _, err := svc.SetPreferences(ctx, owner, "recruiter", qbank2.Prefs{Required: []string{"labels"}}); err != nil {
		t.Fatal(err)
	}
	label, _ := svc.CreateLabel(ctx, owner, "recruiter", "Ops", "red", nil)
	cur, _ := svc.Get(ctx, owner, "recruiter", q.ID.String())
	cur, err = svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: cur.UpdatedAt, SetLabels: true, LabelIDs: []uuid.UUID{label.ID}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: cur.UpdatedAt, SetLabels: true, LabelIDs: []uuid.UUID{}}); !apperror.IsCode(err, apperror.CodeQuestionBankFieldInvalid) {
		t.Errorf("removing the last required label: %v", err)
	}
	// Bulk edit goes through the same rule and reports it per question.
	out, err := svc.BulkEdit(ctx, owner, "recruiter", qbank2.BulkEditInput{Items: []qbank2.BulkItem{{ID: q.ID}}, RemoveLabels: []uuid.UUID{label.ID}})
	if err != nil || out.Items[0].Outcome != "failed" {
		t.Errorf("bulk removal of a required label: %v %+v", err, out)
	}
	// Required fields that were switched off no longer apply.
	if _, err := svc.SetPreferences(ctx, owner, "recruiter", qbank2.Prefs{}); err != nil {
		t.Fatal(err)
	}
	if err := svc.CheckRequiredOnCreate(ctx, owner, map[string]bool{}); err != nil {
		t.Errorf("after switching off: %v", err)
	}
}

// QB2-O14: filter field order and visibility.
func TestFilterFieldConfiguration(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	base, err := svc.Fields(ctx, owner, "recruiter")
	if err != nil || len(base) < 10 {
		t.Fatalf("fields: %v %d", err, len(base))
	}
	for _, f := range base {
		if f.Hidden {
			t.Errorf("%s hidden by default", f.Key)
		}
	}
	if _, err := svc.SetPreferences(ctx, owner, "recruiter", qbank2.Prefs{FilterFields: qbank2.PrefFilterFields{Order: []string{"source", "difficulty"}, Hidden: []string{"answer_time", "used"}}}); err != nil {
		t.Fatal(err)
	}
	fields, _ := svc.Fields(ctx, owner, "recruiter")
	if fields[0].Key != "source" || fields[1].Key != "difficulty" || len(fields) != len(base) {
		t.Errorf("order: %s %s (%d vs %d)", fields[0].Key, fields[1].Key, len(fields), len(base))
	}
	hidden := map[string]bool{}
	for _, f := range fields {
		if f.Hidden {
			hidden[f.Key] = true
		}
	}
	if !hidden["answer_time"] || !hidden["used"] || len(hidden) != 2 {
		t.Errorf("hidden: %v", hidden)
	}
	// Hidden fields still filter and parse: they are only removed from the pickers.
	if _, err := svc.SearchItems(ctx, owner, "recruiter", qbank2.SearchRequest{Filter: qbank2.Node{Field: "used", Op: "gte", Values: []string{"0"}}}); err != nil {
		t.Errorf("hidden field no longer filters: %v", err)
	}
	if _, err := svc.ParseRQL(ctx, owner, "recruiter", `used >= 0`); err != nil {
		t.Errorf("hidden field no longer parses: %v", err)
	}
	// A custom field joins the end of an ordered list, and a deleted one is dropped from the saved order.
	admin := seedUser(t, ctx, pool, "admin")
	if err := svc.Ents.SetOverride(ctx, admin, owner, qbank2.KeyMaxCustomFields, float64(5), "test: allow custom fields", nil); err != nil {
		t.Fatal(err)
	}
	def, err := svc.CreateFieldDefinition(ctx, owner, "recruiter", qbank2.FieldDefInput{Key: "team", Name: "Team", Type: "text"})
	if err != nil {
		t.Fatalf("custom field: %v", err)
	}
	fields, _ = svc.Fields(ctx, owner, "recruiter")
	if fields[0].Key != "source" || fields[len(fields)-1].Key != "cf.team" {
		t.Errorf("an ordered list keeps its order and a new custom field joins the end: first=%s last=%s", fields[0].Key, fields[len(fields)-1].Key)
	}
	// A column for a custom field can be saved, and goes away with the field.
	if _, err := svc.SetPreferences(ctx, owner, "recruiter", qbank2.Prefs{View: qbank2.PrefView{Columns: []string{"status", "cf.team"}}}); err != nil {
		t.Fatalf("custom column: %v", err)
	}
	if _, err := svc.DeleteFieldDefinition(ctx, owner, "recruiter", def.ID); err != nil {
		t.Fatal(err)
	}
	after, err := svc.Preferences(ctx, owner, "recruiter")
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range after.View.Columns {
		if c == "cf.team" {
			t.Error("a column of a deleted custom field is still saved")
		}
	}
}

// QB2-O15: nothing leaks between accounts and the legacy list endpoint follows the account's values.
func TestOptionsAreScopedPerAccount(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	a := seedUser(t, ctx, pool, "recruiter")
	b := seedUser(t, ctx, pool, "recruiter")
	if _, err := svc.CreateOption(ctx, a, "recruiter", qbank2.KindQuestionType, qbank2.OptionInput{Name: "Live coding"}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateOption(ctx, a, "recruiter", qbank2.KindDifficulty, "easy", qbank2.OptionPatch{Name: strp("Warm-up")}); err != nil {
		t.Fatal(err)
	}
	bt := listKind(t, ctx, svc, b, qbank2.KindQuestionType)
	if _, ok := optionByKey(bt, "live_coding"); ok || len(bt) != 6 {
		t.Errorf("account B sees account A's types: %d", len(bt))
	}
	if e, _ := optionByKey(listKind(t, ctx, svc, b, qbank2.KindDifficulty), "easy"); e.Name != "Easy" {
		t.Errorf("account B sees account A's rename: %q", e.Name)
	}
	// The legacy core validates against the account's own list.
	if _, err := core.Create(ctx, a, "recruiter", rbdomain.CreateInput{Content: "Walk me through a live coding exercise you designed", QuestionType: strp("live_coding")}); err != nil {
		t.Errorf("account A cannot use its own type: %v", err)
	}
	if _, err := core.Create(ctx, b, "recruiter", rbdomain.CreateInput{Content: "Walk me through a live coding exercise you designed", QuestionType: strp("live_coding")}); err == nil {
		t.Error("account B used account A's type")
	}
	// Legacy list filter accepts it for A only.
	if _, err := core.List(ctx, a, "recruiter", rbdomain.ListQuery{QuestionType: "live_coding"}); err != nil {
		t.Errorf("A legacy list: %v", err)
	}
	if _, err := core.List(ctx, b, "recruiter", rbdomain.ListQuery{QuestionType: "live_coding"}); err == nil {
		t.Error("B legacy list accepted A's type")
	}
	// Deleting an account removes its options with it.
	if _, err := pool.Exec(ctx, `DELETE FROM public.users WHERE id = $1`, a); err != nil {
		t.Fatal(err)
	}
	var left int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM public.bank_options WHERE owner_id = $1`, a).Scan(&left)
	if left != 0 {
		t.Errorf("options survived their owner: %d", left)
	}
}

var _ = pgxpool.New

// QB2-O16: a label is deleted for good by its owner only; recruiters cannot touch system labels or each other's.
func TestDeleteLabelScopes(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	a := seedUser(t, ctx, pool, "recruiter")
	b := seedUser(t, ctx, pool, "recruiter")
	admin := seedUser(t, ctx, pool, "admin")
	mine, err := svc.CreateLabel(ctx, a, "recruiter", "Backend", "teal", nil)
	if err != nil {
		t.Fatal(err)
	}
	system, err := svc.CreateLabel(ctx, admin, "admin", "Company-wide", "blue", nil)
	if err != nil {
		t.Fatal(err)
	}
	has := func(owner uuid.UUID, id uuid.UUID) bool {
		ls, err := svc.ListLabels(ctx, owner, "recruiter", true)
		if err != nil {
			t.Fatal(err)
		}
		for _, l := range ls {
			if l.ID == id {
				return true
			}
		}
		return false
	}
	if _, err := svc.DeleteLabel(ctx, b, "recruiter", mine.ID); err == nil {
		t.Error("another recruiter deleted a label that is not theirs")
	}
	if _, err := svc.DeleteLabel(ctx, a, "recruiter", system.ID); err == nil {
		t.Error("a recruiter deleted a system label")
	}
	if _, err := svc.DeleteLabel(ctx, a, "candidate", mine.ID); err == nil {
		t.Error("a non-recruiter deleted a label")
	}
	if !has(a, mine.ID) || !has(a, system.ID) {
		t.Fatal("refused deletes must leave the labels in place")
	}
	if _, err := svc.DeleteLabel(ctx, a, "recruiter", mine.ID); err != nil {
		t.Fatalf("owner delete: %v", err)
	}
	if has(a, mine.ID) {
		t.Error("deleted label is still listed")
	}
	if _, err := svc.DeleteLabel(ctx, a, "recruiter", mine.ID); err == nil {
		t.Error("deleting twice should say not found")
	}
	if _, err := svc.DeleteLabel(ctx, admin, "admin", system.ID); err != nil {
		t.Fatalf("admin delete: %v", err)
	}
	// The name is free again for a new label.
	if _, err := svc.CreateLabel(ctx, a, "recruiter", "Backend", "teal", nil); err != nil {
		t.Errorf("re-create after delete: %v", err)
	}
}

// QB2-O17: the topic facet is a tree: parents of a used topic are listed, in path order, with their depth.
func TestTopicFacetIsATree(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	var root, child uuid.UUID
	if err := pool.QueryRow(ctx, `INSERT INTO public.question_topics (owner_id, depth, slug, name, path) VALUES ($1, 1, 'zz-root', 'Zz Root', 'zz-root') RETURNING id`, owner).Scan(&root); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO public.question_topics (owner_id, parent_id, depth, slug, name, path) VALUES ($1, $2, 2, 'leaf', 'Leaf', 'zz-root/leaf') RETURNING id`, owner, root).Scan(&child); err != nil {
		t.Fatal(err)
	}
	if _, err := core.Create(ctx, owner, "recruiter", rbdomain.CreateInput{Content: "What is a goroutine, exactly?", TopicID: &child}); err != nil {
		t.Fatal(err)
	}
	res, err := svc.Options(ctx, owner, "recruiter", "topic", "", qbank2.Node{})
	if err != nil {
		t.Fatal(err)
	}
	var got []qbank2.FacetOption
	for _, o := range res.Options {
		if o.ID == root.String() || o.ID == child.String() {
			got = append(got, o)
		}
	}
	if len(got) != 2 || got[0].ID != root.String() || got[0].Depth != 1 || got[0].Label != "Zz Root" || got[1].Depth != 2 || got[1].Count != 1 {
		t.Errorf("topic facet is not an ordered tree: %+v", got)
	}
}

// Creating, deleting and creating again labels never hits a plan limit.
func TestLabelsHaveNoCreationCap(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	var first qbank2.Label
	for i := 0; i < 60; i++ {
		l, err := svc.CreateLabel(ctx, owner, "recruiter", fmt.Sprintf("Label %d", i), "gray", nil)
		if err != nil {
			t.Fatalf("label %d: %v", i, err)
		}
		if i == 0 {
			first = l
		}
	}
	if _, err := svc.DeleteLabel(ctx, owner, "recruiter", first.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateLabel(ctx, owner, "recruiter", "After delete", "gray", nil); err != nil {
		t.Fatalf("create after delete: %v", err)
	}
}

// A required custom field must have a value when a question is created; optional ones may be left out.
func TestRequiredCustomFieldOnCreate(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	if _, err := svc.CreateFieldDefinition(ctx, owner, "recruiter", qbank2.FieldDefInput{Key: "client", Name: "Client", Type: "text", Required: true}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateFieldDefinition(ctx, owner, "recruiter", qbank2.FieldDefInput{Key: "team", Name: "Team", Type: "text"}); err != nil {
		t.Fatal(err)
	}
	for name, in := range map[string]map[string]any{
		"nothing":       nil,
		"blank":         {"client": "   "},
		"explicit nil":  {"client": nil},
		"only optional": {"team": "Platform"},
	} {
		if _, err := svc.PrepareCreateCustom(ctx, owner, in); !apperror.IsCode(err, apperror.CodeQuestionBankFieldInvalid) {
			t.Errorf("%s: want field invalid, got %v", name, err)
		}
	}
	if _, err := svc.PrepareCreateCustom(ctx, owner, map[string]any{"client": "Acme", "nope": "x"}); !apperror.IsCode(err, apperror.CodeQuestionBankFieldInvalid) {
		t.Errorf("unknown field must be refused, got %v", err)
	}
	got, err := svc.PrepareCreateCustom(ctx, owner, map[string]any{"client": "Acme"})
	if err != nil || got["client"] != "Acme" {
		t.Fatalf("valid values: %v %v", got, err)
	}
}

// A recruiter asks for a higher limit, an Admin decides, and an approval really changes the limit.
func TestLimitRequestLifecycle(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	other := seedUser(t, ctx, pool, "recruiter")
	admin := seedUser(t, ctx, pool, "admin")
	before, _, _ := svc.Ents.Int(ctx, owner, qbank2.KeyMaxActive)

	for name, c := range map[string]struct {
		key   string
		value int
		why   string
	}{
		"not requestable": {qbank2.KeyMaxLabelsPerQ, 99, "need it"},
		"not higher":      {qbank2.KeyMaxActive, int(before), "need it"},
		"no reason":       {qbank2.KeyMaxActive, int(before) + 10, " "},
	} {
		if _, err := svc.RequestLimit(ctx, owner, "recruiter", c.key, c.value, c.why); !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("%s: want validation error, got %v", name, err)
		}
	}
	if _, err := svc.RequestLimit(ctx, admin, "admin", qbank2.KeyMaxActive, int(before)+10, "x y z"); !apperror.IsCode(err, apperror.CodeForbidden) {
		t.Errorf("an admin cannot file a request, got %v", err)
	}

	req, err := svc.RequestLimit(ctx, owner, "recruiter", qbank2.KeyMaxActive, int(before)+50, "A new hiring round")
	if err != nil || req.Status != qbank2.RequestPending || req.CurrentLimit != int(before) {
		t.Fatalf("request: %+v %v", req, err)
	}
	if _, err := svc.RequestLimit(ctx, owner, "recruiter", qbank2.KeyMaxActive, int(before)+60, "Again"); !apperror.IsCode(err, apperror.CodeLimitRequestOpen) {
		t.Errorf("a second open request must be refused, got %v", err)
	}
	// Another account cannot see or cancel it.
	if mine, _ := svc.MyLimitRequests(ctx, other, "recruiter"); len(mine) != 0 {
		t.Errorf("another account sees %d requests", len(mine))
	}
	if _, err := svc.CancelLimitRequest(ctx, other, "recruiter", req.ID); !apperror.IsCode(err, apperror.CodeLimitRequestNotFound) {
		t.Errorf("cancel by another account: %v", err)
	}
	if _, _, err := svc.AdminLimitRequests(ctx, "recruiter", "", 10, 0); !apperror.IsCode(err, apperror.CodeForbidden) {
		t.Errorf("a recruiter cannot list requests: %v", err)
	}
	list, total, err := svc.AdminLimitRequests(ctx, "admin", qbank2.RequestPending, 100, 0)
	if err != nil || total < 1 {
		t.Fatalf("admin list: %v %d", err, total)
	}
	var seen bool
	for _, r := range list {
		if r.ID == req.ID {
			seen = r.OwnerEmail != "" && r.Usage != nil
		}
	}
	if !seen {
		t.Error("the request is missing from the admin list or lacks the account and usage")
	}

	// Declining needs a reason and changes nothing.
	if _, err := svc.DecideLimitRequest(ctx, admin, "admin", req.ID, false, nil, ""); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Errorf("decline without a reason: %v", err)
	}
	grant := int(before) + 25
	done, err := svc.DecideLimitRequest(ctx, admin, "admin", req.ID, true, &grant, "Granted half")
	if err != nil || done.Status != qbank2.RequestApproved || done.GrantedValue == nil || *done.GrantedValue != grant {
		t.Fatalf("approve: %+v %v", done, err)
	}
	if n, source, _ := svc.Ents.Int(ctx, owner, qbank2.KeyMaxActive); n != int64(grant) || source != qbank2.SourceOverride {
		t.Errorf("the limit after approval: %d (%s), want %d from an override", n, source, grant)
	}
	if _, err := svc.DecideLimitRequest(ctx, admin, "admin", req.ID, false, nil, "too late"); !apperror.IsCode(err, apperror.CodeLimitRequestDecided) {
		t.Errorf("deciding twice: %v", err)
	}
	if _, err := svc.CancelLimitRequest(ctx, owner, "recruiter", req.ID); !apperror.IsCode(err, apperror.CodeLimitRequestDecided) {
		t.Errorf("cancelling a decided request: %v", err)
	}

	// After a decision a new request can be filed; rejecting leaves the limit alone.
	next, err := svc.RequestLimit(ctx, owner, "recruiter", qbank2.KeyMaxActive, grant+100, "More")
	if err != nil {
		t.Fatal(err)
	}
	rej, err := svc.DecideLimitRequest(ctx, admin, "admin", next.ID, false, nil, "Not now")
	if err != nil || rej.Status != qbank2.RequestRejected || rej.DecisionNote == nil {
		t.Fatalf("reject: %+v %v", rej, err)
	}
	if n, _, _ := svc.Ents.Int(ctx, owner, qbank2.KeyMaxActive); n != int64(grant) {
		t.Errorf("a rejection changed the limit to %d", n)
	}
	// A recruiter can withdraw an open request.
	third, _ := svc.RequestLimit(ctx, owner, "recruiter", qbank2.KeyMaxActive, grant+5, "Small bump")
	if c, err := svc.CancelLimitRequest(ctx, owner, "recruiter", third.ID); err != nil || c.Status != qbank2.RequestCancelled {
		t.Errorf("cancel: %+v %v", c, err)
	}
}
