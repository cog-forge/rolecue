package qbank2

import (
	"errors"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

func TestSlugKey(t *testing.T) {
	cases := []struct{ in, want string }{
		{"Expert", "expert"},
		{"  Hard core!  ", "hard_core"},
		{"Câu hỏi khó", "cau_hoi_kho"},
		{"Đường dài", "duong_dai"},
		{"C++ 17", "c_17"},
		{"", "option"},
		{"***", "option"},
		{"😀", "option"},
		{"a---b___c", "a_b_c"},
		{"UPPER lower 123", "upper_lower_123"},
		{"In Review (QA)", "in_review_qa"},
		{"Ünïcödé", "unicode"},
	}
	for _, c := range cases {
		if got := slugKey(c.in); got != c.want {
			t.Errorf("slugKey(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

func TestSlugKeyLengthCap(t *testing.T) {
	got := slugKey(strings.Repeat("abc ", 40))
	if len(got) > maxOptionKeyLen {
		t.Fatalf("key too long: %d", len(got))
	}
	if strings.HasSuffix(got, "_") || strings.HasPrefix(got, "_") {
		t.Fatalf("key has a stray underscore: %q", got)
	}
}

func TestUniqueKey(t *testing.T) {
	taken := map[string]struct{}{"expert": {}, "expert_2": {}, "expert_3": {}}
	if got := uniqueKey("expert", taken); got != "expert_4" {
		t.Errorf("got %q", got)
	}
	if got := uniqueKey("fresh", taken); got != "fresh" {
		t.Errorf("got %q", got)
	}
	long := strings.Repeat("a", maxOptionKeyLen)
	taken2 := map[string]struct{}{long: {}}
	got := uniqueKey(long, taken2)
	if len(got) > maxOptionKeyLen || got == long {
		t.Errorf("long key collision not resolved within the cap: %q (%d)", got, len(got))
	}
}

func TestCleanOptionName(t *testing.T) {
	ok := []struct{ in, want string }{
		{"Expert", "Expert"},
		{"  Needs   review ", "Needs review"},
		{strings.Repeat("é", 40), strings.Repeat("é", 40)},
		{"Cấp độ khó", "Cấp độ khó"},
		{"a\x00b", "ab"}, // control characters are stripped, not rejected
	}
	for _, c := range ok {
		got, err := cleanOptionName(c.in)
		if err != nil || got != c.want {
			t.Errorf("cleanOptionName(%q) = %q, %v", c.in, got, err)
		}
	}
	for _, in := range []string{"", "   ", strings.Repeat("x", 41)} {
		if _, err := cleanOptionName(in); err == nil {
			t.Errorf("cleanOptionName(%q) accepted", in)
		}
	}
}

func TestCleanOptionDescription(t *testing.T) {
	if d, err := cleanOptionDescription(nil); d != nil || err != nil {
		t.Fatal("nil must stay nil")
	}
	blank := "   "
	if d, err := cleanOptionDescription(&blank); d != nil || err != nil {
		t.Fatal("blank must clear")
	}
	text := "  When a question needs a second look  "
	d, err := cleanOptionDescription(&text)
	if err != nil || d == nil || *d != "When a question needs a second look" {
		t.Fatalf("got %v %v", d, err)
	}
	long := strings.Repeat("x", 201)
	if _, err := cleanOptionDescription(&long); err == nil {
		t.Fatal("201 characters accepted")
	}
	exact := strings.Repeat("x", 200)
	if _, err := cleanOptionDescription(&exact); err != nil {
		t.Fatal("200 characters rejected")
	}
}

func TestNormalizeOptionColor(t *testing.T) {
	good := map[string]string{"": "", "  ": "", "#FFF": "#ffffff", "fff": "#ffffff", "3366FF": "#3366ff", "#3366ff": "#3366ff", "#AbC": "#aabbcc"}
	for in, want := range good {
		got, err := normalizeOptionColor(in)
		if err != nil || got != want {
			t.Errorf("normalizeOptionColor(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, in := range []string{"red", "#12345", "#gggggg", "rgb(0,0,0)", "#1234567", "javascript:1"} {
		if _, err := normalizeOptionColor(in); err == nil {
			t.Errorf("normalizeOptionColor(%q) accepted", in)
		}
	}
}

func sampleDifficulty() []sysOption {
	return []sysOption{{"easy", "Easy", "#16a34a"}, {"medium", "Medium", "#d97706"}, {"hard", "Hard", "#dc2626"}}
}

func keysIn(list []Option) []string {
	out := make([]string, len(list))
	for i, o := range list {
		out[i] = o.Key
	}
	return out
}

func TestMergeOptionsDefaults(t *testing.T) {
	got := mergeOptions(KindDifficulty, sampleDifficulty(), nil)
	if !reflect.DeepEqual(keysIn(got), []string{"easy", "medium", "hard"}) {
		t.Fatalf("order: %v", keysIn(got))
	}
	for _, o := range got {
		if !o.System || o.Customized || o.Hidden || o.Name != o.DefaultName || o.Color != o.DefaultColor {
			t.Errorf("default option looks customised: %+v", o)
		}
	}
}

func TestMergeOptionsOverrides(t *testing.T) {
	desc := "Warm-up"
	rows := []optionRow{
		{Key: "easy", Name: "Beginner", Color: "#112233", Description: &desc, Position: 20},
		{Key: "hard", Name: "Hard", Color: "", Position: 0, Hidden: true},
		{Key: "expert", IsCustom: true, Name: "Expert", Color: "#7c3aed", Position: 30},
	}
	got := mergeOptions(KindDifficulty, sampleDifficulty(), rows)
	if !reflect.DeepEqual(keysIn(got), []string{"hard", "medium", "easy", "expert"}) {
		t.Fatalf("order by position: %v", keysIn(got))
	}
	by := map[string]Option{}
	for _, o := range got {
		by[o.Key] = o
	}
	if e := by["easy"]; e.Name != "Beginner" || e.DefaultName != "Easy" || e.Color != "#112233" || e.DefaultColor != "#16a34a" || !e.Customized || e.Description == nil {
		t.Errorf("easy override wrong: %+v", e)
	}
	if h := by["hard"]; !h.Hidden || !h.Customized || h.Color != "#dc2626" {
		t.Errorf("hidden system value wrong: %+v", h)
	}
	if x := by["expert"]; x.System || x.Customized || x.Name != "Expert" {
		t.Errorf("custom value wrong: %+v", x)
	}
}

func TestMergeOptionsPositionOnlyIsNotCustomised(t *testing.T) {
	rows := []optionRow{{Key: "medium", Name: "Medium", Color: "", Position: 5}}
	got := mergeOptions(KindDifficulty, sampleDifficulty(), rows)
	for _, o := range got {
		if o.Key == "medium" && o.Customized {
			t.Fatal("reordering alone must not count as customising")
		}
	}
	empty := ""
	rows = []optionRow{{Key: "medium", Name: "Medium", Description: &empty}}
	for _, o := range mergeOptions(KindDifficulty, sampleDifficulty(), rows) {
		if o.Key == "medium" && o.Customized {
			t.Fatal("an empty description must not count as customising")
		}
	}
}

func TestMergeOptionsIgnoresStaleOverrides(t *testing.T) {
	// A non-custom row for a key that is no longer a system value (a removed built-in) must not appear.
	rows := []optionRow{{Key: "legacy", IsCustom: false, Name: "Legacy"}}
	got := mergeOptions(KindDifficulty, sampleDifficulty(), rows)
	if len(got) != 3 {
		t.Fatalf("stale override leaked: %v", keysIn(got))
	}
}

func TestMergeOptionsSortTieBreak(t *testing.T) {
	rows := []optionRow{
		{Key: "zeta", IsCustom: true, Name: "Zeta", Position: 0},
		{Key: "alpha", IsCustom: true, Name: "Alpha", Position: 0},
	}
	got := mergeOptions(KindDifficulty, sampleDifficulty(), rows)
	// position 0 ties: the system value first, then custom by name.
	if got[0].Key != "easy" || got[1].Key != "alpha" || got[2].Key != "zeta" {
		t.Fatalf("tie-break: %v", keysIn(got))
	}
}

func TestNameTaken(t *testing.T) {
	list := mergeOptions(KindDifficulty, sampleDifficulty(), nil)
	if !nameTaken(list, "EASY", "") || !nameTaken(list, "easy", "hard") {
		t.Fatal("case-insensitive clash missed")
	}
	if nameTaken(list, "easy", "easy") {
		t.Fatal("an option clashed with itself")
	}
	if nameTaken(list, "Expert", "") {
		t.Fatal("false clash")
	}
}

func TestPlanReorder(t *testing.T) {
	list := mergeOptions(KindDifficulty, sampleDifficulty(), nil)
	got, err := planReorder(list, []string{"hard", "easy", "medium"})
	if err != nil || !reflect.DeepEqual(got, []string{"hard", "easy", "medium"}) {
		t.Fatalf("%v %v", got, err)
	}
	// A key the client did not know about keeps its place at the end.
	got, err = planReorder(list, []string{"hard", "easy"})
	if err != nil || !reflect.DeepEqual(got, []string{"hard", "easy", "medium"}) {
		t.Fatalf("missing key: %v %v", got, err)
	}
	if _, err := planReorder(list, []string{"nope"}); err == nil {
		t.Fatal("unknown key accepted")
	}
	if _, err := planReorder(list, []string{"easy", "easy"}); err == nil {
		t.Fatal("duplicate key accepted")
	}
	got, err = planReorder(list, nil)
	if err != nil || !reflect.DeepEqual(got, []string{"easy", "medium", "hard"}) {
		t.Fatalf("empty order: %v %v", got, err)
	}
}

func TestCheckReplacement(t *testing.T) {
	statuses := mergeOptions(KindStatus, systemOptions[KindStatus], []optionRow{
		{Key: "in_review", IsCustom: true, Name: "In review", Position: 30},
		{Key: "blocked", IsCustom: true, Name: "Blocked", Position: 40},
	})
	s := func(v string) *string { return &v }
	if err := checkReplacement(KindStatus, "blocked", nil, statuses); err != nil {
		t.Errorf("nil clears: %v", err)
	}
	if err := checkReplacement(KindStatus, "blocked", s(""), statuses); err != nil {
		t.Errorf("blank clears: %v", err)
	}
	if err := checkReplacement(KindStatus, "blocked", s("in_review"), statuses); err != nil {
		t.Errorf("custom replacement: %v", err)
	}
	if err := checkReplacement(KindStatus, "blocked", s("ready"), statuses); err == nil {
		t.Error("a system status cannot be stored on a question")
	}
	if err := checkReplacement(KindStatus, "blocked", s("blocked"), statuses); err == nil {
		t.Error("replacing a value with itself accepted")
	}
	if err := checkReplacement(KindStatus, "blocked", s("ghost"), statuses); err == nil {
		t.Error("unknown replacement accepted")
	}

	diff := mergeOptions(KindDifficulty, sampleDifficulty(), []optionRow{{Key: "easy", Name: "Easy", Hidden: true}, {Key: "expert", IsCustom: true, Name: "Expert"}})
	if err := checkReplacement(KindDifficulty, "expert", s("hard"), diff); err != nil {
		t.Errorf("system replacement for difficulty: %v", err)
	}
	if err := checkReplacement(KindDifficulty, "expert", s("easy"), diff); err == nil {
		t.Error("hidden replacement accepted")
	}
}

func TestDescriptorsAndLookup(t *testing.T) {
	list := mergeOptions(KindDifficulty, sampleDifficulty(), []optionRow{
		{Key: "easy", Name: "Beginner", Position: 0},
		{Key: "hard", Name: "Hard", Hidden: true, Position: 20},
	})
	d := descriptors(list)
	if len(d) != 2 || d[0].ID != "easy" || d[0].Label != "Beginner" || d[0].Color == "" {
		t.Fatalf("descriptors: %+v", d)
	}
	look := byNameLookup(list)
	for in, want := range map[string]string{"easy": "easy", "Beginner": "easy", " beginner ": "easy", "HARD": "hard", "medium": "medium"} {
		if got, ok := look(in); !ok || got != want {
			t.Errorf("lookup(%q) = %q, %v", in, got, ok)
		}
	}
	if _, ok := look("expert"); ok {
		t.Error("unknown value resolved")
	}
}

func TestKeysOf(t *testing.T) {
	list := mergeOptions(KindDifficulty, sampleDifficulty(), []optionRow{{Key: "hard", Name: "Hard", Hidden: true, Position: 20}})
	if k := keysOf(list, true); len(k) != 3 {
		t.Errorf("with hidden: %v", k)
	}
	if k := keysOf(list, false); len(k) != 2 || has(k, "hard") {
		t.Errorf("without hidden: %v", k)
	}
}

func TestCanHide(t *testing.T) {
	if canHide(KindStatus) {
		t.Error("statuses must not be hideable")
	}
	for _, k := range []string{KindDifficulty, KindQuestionType, KindSeniority, KindArchiveReason} {
		if !canHide(k) {
			t.Errorf("%s must be hideable", k)
		}
	}
}

func TestValidKindAndSystemCatalog(t *testing.T) {
	for _, k := range OptionKinds {
		if !validKind(k) {
			t.Errorf("%s not valid", k)
		}
	}
	if validKind("nope") || validKind("") {
		t.Error("bogus kind accepted")
	}
	// Every non-seniority kind must have a catalogue, with unique keys and names and hex colours.
	for _, k := range OptionKinds {
		if k == KindSeniority {
			continue
		}
		seenKey, seenName := map[string]bool{}, map[string]bool{}
		for _, o := range systemOptions[k] {
			if seenKey[o.Key] || seenName[strings.ToLower(o.Name)] {
				t.Errorf("%s: duplicate %q", k, o.Key)
			}
			seenKey[o.Key], seenName[strings.ToLower(o.Name)] = true, true
			if _, err := normalizeOptionColor(o.Color); err != nil || o.Color == "" {
				t.Errorf("%s/%s: bad colour %q", k, o.Key, o.Color)
			}
			if slugKey(o.Key) != o.Key {
				t.Errorf("%s: system key %q is not a clean key", k, o.Key)
			}
		}
	}
	for _, r := range []string{"active", "all", "none", "auto", "null"} {
		if _, ok := reservedOptionKeys[r]; !ok {
			t.Errorf("%q should be reserved", r)
		}
	}
}

func TestStatusCompile(t *testing.T) {
	custom := map[string]struct{}{"in_review": {}}
	run := func(op string, vals ...string) (string, []any, error) {
		b := &builder{}
		sql, err := statusCompile(custom)(b, op, vals)
		return sql, b.args, err
	}
	sql, args, err := run("in", "archived")
	if err != nil || sql != "(NOT rq.is_active)" || len(args) != 0 {
		t.Errorf("archived: %q %v %v", sql, args, err)
	}
	sql, _, err = run("in", "ready")
	if err != nil || !strings.Contains(sql, "rq.status_key IS NULL") || !strings.Contains(sql, "rq.is_active") {
		t.Errorf("ready must exclude custom statuses: %q %v", sql, err)
	}
	sql, _, err = run("in", "draft")
	if err != nil || !strings.Contains(sql, "NOT ") || !strings.Contains(sql, "rq.status_key IS NULL") {
		t.Errorf("draft: %q %v", sql, err)
	}
	sql, args, err = run("in", "in_review", "archived")
	if err != nil || !strings.Contains(sql, "rq.status_key = $1") || !strings.Contains(sql, " OR ") || !reflect.DeepEqual(args, []any{"in_review"}) {
		t.Errorf("custom: %q %v %v", sql, args, err)
	}
	sql, _, err = run("not_in", "ready")
	if err != nil || !strings.HasPrefix(sql, "NOT ") {
		t.Errorf("not_in: %q %v", sql, err)
	}
	if _, _, err := run("in", "ghost"); err == nil {
		t.Error("unknown status accepted")
	}
	if _, _, err := run("in"); err == nil {
		t.Error("empty status accepted")
	}
	if _, _, err := run("gte", "ready"); err == nil {
		t.Error("unsupported operator accepted")
	}
	// A value is bound as a parameter, never spliced into SQL.
	if sql, _, _ := run("in", "in_review"); strings.Contains(sql, "in_review") {
		t.Errorf("status value spliced into SQL: %q", sql)
	}
}

func TestLevelCompile(t *testing.T) {
	const id = "00000000-0000-4000-8000-000000000002"
	allowed := map[string]struct{}{id: {}}
	b := &builder{}
	if _, err := levelCompile(allowed)(b, "in", []string{"11111111-1111-4111-8111-111111111111"}); err == nil {
		t.Error("another account's level accepted")
	}
	b = &builder{}
	sql, err := levelCompile(allowed)(b, "in", []string{strings.ToUpper(id)})
	if err != nil || !strings.Contains(sql, "rq.level_id") {
		t.Errorf("own level: %q %v", sql, err)
	}
	b = &builder{}
	if sql, err := levelCompile(allowed)(b, "empty", nil); err != nil || !strings.Contains(sql, "IS NULL") {
		t.Errorf("empty op: %q %v", sql, err)
	}
}

func TestBuildRegistryUsesAccountOptions(t *testing.T) {
	sets := OptionSets{
		KindStatus:       mergeOptions(KindStatus, systemOptions[KindStatus], []optionRow{{Key: "in_review", IsCustom: true, Name: "In review", Position: 30}}),
		KindDifficulty:   mergeOptions(KindDifficulty, sampleDifficulty(), []optionRow{{Key: "expert", IsCustom: true, Name: "Expert", Position: 30}}),
		KindQuestionType: mergeOptions(KindQuestionType, systemOptions[KindQuestionType], []optionRow{{Key: "case_study", IsCustom: true, Name: "Case study", Position: 70}}),
		KindSeniority:    mergeOptions(KindSeniority, []sysOption{{"00000000-0000-4000-8000-000000000002", "junior", ""}}, nil),
	}
	reg := BuildRegistry(nil, nil, sets)
	compile := func(f *Node) error {
		_, err := reg.buildWhere(uuid.Nil, *f, "", false)
		return err
	}
	for _, n := range []Node{
		{Field: "difficulty", Op: "in", Values: []string{"expert"}},
		{Field: "question_type", Op: "in", Values: []string{"case_study"}},
		{Field: "status", Op: "in", Values: []string{"in_review"}},
	} {
		n := n
		if err := compile(&n); err != nil {
			t.Errorf("%s=%v: %v", n.Field, n.Values, err)
		}
	}
	for _, n := range []Node{
		{Field: "difficulty", Op: "in", Values: []string{"insane"}},
		{Field: "question_type", Op: "in", Values: []string{"quiz"}},
		{Field: "status", Op: "in", Values: []string{"nope"}},
	} {
		n := n
		if err := compile(&n); err == nil {
			t.Errorf("%s=%v accepted", n.Field, n.Values)
		}
	}
	descs := reg.Descriptors(nil)
	var diff FieldDescriptor
	for _, d := range descs {
		if d.Key == "difficulty" {
			diff = d
		}
	}
	if len(diff.Options) != 4 || diff.Options[3].Label != "Expert" {
		t.Errorf("difficulty options: %+v", diff.Options)
	}
}

func TestFacetFromOptions(t *testing.T) {
	list := mergeOptions(KindDifficulty, sampleDifficulty(), []optionRow{
		{Key: "easy", Name: "Beginner", Position: 0},
		{Key: "hard", Name: "Hard", Hidden: true, Position: 20},
		{Key: "expert", IsCustom: true, Name: "Expert", Position: 30},
	})
	used := []FieldOption{{ID: "hard"}, {ID: "easy"}, {ID: "orphan"}}
	opts, counts := facetFromOptions(list, used, []int64{4, 9, 7}, "")
	got := make([]string, len(opts))
	for i, o := range opts {
		got[i] = o.ID
	}
	// order is configured order; hidden "hard" stays because 4 questions still hold it; the orphan is dropped.
	if !reflect.DeepEqual(got, []string{"easy", "medium", "hard", "expert"}) || !reflect.DeepEqual(counts, []int64{9, 0, 4, 0}) {
		t.Fatalf("%v %v", got, counts)
	}
	if opts[0].Label != "Beginner" || opts[0].Color == "" {
		t.Errorf("label/colour not taken from config: %+v", opts[0])
	}
	// hidden with no questions disappears
	opts, _ = facetFromOptions(list, nil, nil, "")
	for _, o := range opts {
		if o.ID == "hard" {
			t.Error("unused hidden value listed")
		}
	}
	// search matches the display name, case-insensitively
	opts, _ = facetFromOptions(list, nil, nil, "BEGIN")
	if len(opts) != 1 || opts[0].ID != "easy" {
		t.Errorf("search: %+v", opts)
	}
}

func TestOrderFields(t *testing.T) {
	in := []FieldDescriptor{{Key: "status"}, {Key: "labels"}, {Key: "difficulty"}, {Key: "level"}, {Key: "cf.team"}}
	got := orderFields(in, []string{"difficulty", "ghost", "status"}, []string{"level", "ghost"})
	keys := make([]string, len(got))
	for i, f := range got {
		keys[i] = f.Key
	}
	// ordered ones first, the rest keep registry order
	if !reflect.DeepEqual(keys, []string{"difficulty", "status", "labels", "level", "cf.team"}) {
		t.Fatalf("order: %v", keys)
	}
	for _, f := range got {
		if f.Hidden != (f.Key == "level") {
			t.Errorf("hidden flag wrong on %s", f.Key)
		}
	}
	if in[0].Key != "status" {
		t.Error("input slice was reordered")
	}
	// no config: untouched order, nothing hidden
	same := orderFields(in, nil, nil)
	for i := range in {
		if same[i].Key != in[i].Key || same[i].Hidden {
			t.Fatalf("empty config changed the list: %+v", same)
		}
	}
	// a duplicate in the order uses its first position
	dup := orderFields(in, []string{"level", "status", "level"}, nil)
	if dup[0].Key != "level" || dup[1].Key != "status" {
		t.Errorf("duplicate order entry: %+v", dup)
	}
}

func prefEnvFixture() prefEnv {
	return prefEnv{
		Sets: OptionSets{
			KindDifficulty:   mergeOptions(KindDifficulty, sampleDifficulty(), []optionRow{{Key: "hard", Name: "Hard", Hidden: true, Position: 20}, {Key: "expert", IsCustom: true, Name: "Expert", Position: 30}}),
			KindQuestionType: mergeOptions(KindQuestionType, systemOptions[KindQuestionType], nil),
			KindSeniority:    mergeOptions(KindSeniority, []sysOption{{"00000000-0000-4000-8000-000000000002", "junior", ""}}, nil),
		},
		Labels: map[string]struct{}{"l1": {}, "l2": {}},
		Topics: map[string]struct{}{"t1": {}},
		Fields: map[string]struct{}{"status": {}, "labels": {}, "difficulty": {}, "cf.team": {}},
		Custom: map[string]struct{}{"cf.team": {}},
	}
}

func str(s string) *string { return &s }

func TestNormalizePrefsStrictAcceptsValid(t *testing.T) {
	secs := int32(120)
	in := Prefs{
		Defaults: PrefDefaults{Difficulty: str("expert"), QuestionType: str("practical"), LevelID: str("00000000-0000-4000-8000-000000000002"),
			TopicID: str("t1"), LabelIDs: []string{"l1", "l2", "l1"}, AnswerTime: &secs},
		Required:     []string{"topic", "difficulty", "topic"},
		View:         PrefView{PageSize: 50, SortField: "created", SortDir: "asc", Columns: []string{"key", "status", "cf.team", "key"}},
		FilterFields: PrefFilterFields{Hidden: []string{"labels"}, Order: []string{"difficulty", "status"}},
	}
	out, err := normalizePrefs(in, prefEnvFixture(), true)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(out.Required, []string{"difficulty", "topic"}) {
		t.Errorf("required not deduped/sorted: %v", out.Required)
	}
	if !reflect.DeepEqual(out.Defaults.LabelIDs, []string{"l1", "l2"}) {
		t.Errorf("labels: %v", out.Defaults.LabelIDs)
	}
	if !reflect.DeepEqual(out.View.Columns, []string{"key", "status", "cf.team"}) || out.View.PageSize != 50 || out.View.SortField != "created" || out.View.SortDir != "asc" {
		t.Errorf("view: %+v", out.View)
	}
	if out.Defaults.AnswerTime == nil || *out.Defaults.AnswerTime != 120 || out.Defaults.TopicID == nil {
		t.Errorf("defaults: %+v", out.Defaults)
	}
}

func TestNormalizePrefsStrictRejects(t *testing.T) {
	big := int32(9999)
	cases := map[string]Prefs{
		"hidden default difficulty": {Defaults: PrefDefaults{Difficulty: str("hard")}},
		"unknown difficulty":        {Defaults: PrefDefaults{Difficulty: str("insane")}},
		"unknown type":              {Defaults: PrefDefaults{QuestionType: str("quiz")}},
		"unknown level":             {Defaults: PrefDefaults{LevelID: str("nope")}},
		"unknown topic":             {Defaults: PrefDefaults{TopicID: str("t9")}},
		"unknown label":             {Defaults: PrefDefaults{LabelIDs: []string{"zz"}}},
		"answer time too high":      {Defaults: PrefDefaults{AnswerTime: &big}},
		"unrequirable field":        {Required: []string{"expected_answer"}},
		"bad page size":             {View: PrefView{PageSize: 33}},
		"unsortable":                {View: PrefView{SortField: "content"}},
		"bad sort dir":              {View: PrefView{SortDir: "sideways"}},
		"unknown column":            {View: PrefView{Columns: []string{"bogus"}}},
		"unknown custom column":     {View: PrefView{Columns: []string{"cf.ghost"}}},
		"too many columns":          {View: PrefView{Columns: []string{"key", "summary", "status", "labels", "difficulty", "level", "type", "topic", "used", "created", "updated", "answer_time", "cf.team"}}},
		"unknown hidden filter":     {FilterFields: PrefFilterFields{Hidden: []string{"ghost"}}},
		"unknown ordered filter":    {FilterFields: PrefFilterFields{Order: []string{"ghost"}}},
		"too many default labels":   {Defaults: PrefDefaults{LabelIDs: []string{"l1", "l2", "3", "4", "5", "6", "7", "8", "9", "10", "11"}}},
	}
	env := prefEnvFixture()
	for i := 3; i <= 11; i++ {
		env.Labels[strconv.Itoa(i)] = struct{}{}
	}
	for name, p := range cases {
		if _, err := normalizePrefs(p, env, true); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestNormalizePrefsLenientDropsStale(t *testing.T) {
	big := int32(9999)
	in := Prefs{
		Defaults: PrefDefaults{Difficulty: str("insane"), QuestionType: str("practical"), LevelID: str("gone"), TopicID: str("t9"),
			LabelIDs: []string{"l1", "deleted"}, AnswerTime: &big},
		Required:     []string{"topic", "expected_answer"},
		View:         PrefView{Columns: []string{"status", "cf.deleted"}},
		FilterFields: PrefFilterFields{Hidden: []string{"labels", "ghost"}, Order: []string{"ghost", "status"}},
	}
	out, err := normalizePrefs(in, prefEnvFixture(), false)
	if err != nil {
		t.Fatal(err)
	}
	if out.Defaults.Difficulty != nil || out.Defaults.LevelID != nil || out.Defaults.TopicID != nil || out.Defaults.AnswerTime != nil {
		t.Errorf("stale defaults kept: %+v", out.Defaults)
	}
	if out.Defaults.QuestionType == nil || !reflect.DeepEqual(out.Defaults.LabelIDs, []string{"l1"}) {
		t.Errorf("valid defaults lost: %+v", out.Defaults)
	}
	if !reflect.DeepEqual(out.Required, []string{"topic"}) {
		t.Errorf("required: %v", out.Required)
	}
	if !reflect.DeepEqual(out.View.Columns, []string{"status"}) {
		t.Errorf("columns: %v", out.View.Columns)
	}
	if !reflect.DeepEqual(out.FilterFields.Hidden, []string{"labels"}) || !reflect.DeepEqual(out.FilterFields.Order, []string{"status"}) {
		t.Errorf("filter fields: %+v", out.FilterFields)
	}
}

func TestNormalizePrefsZeroValueGetsDefaults(t *testing.T) {
	out, err := normalizePrefs(Prefs{}, prefEnvFixture(), true)
	if err != nil {
		t.Fatal(err)
	}
	want := DefaultPrefs()
	if !reflect.DeepEqual(out, want) {
		t.Fatalf("zero value must give defaults:\n got %+v\nwant %+v", out, want)
	}
	// JSON must never carry null arrays: the client iterates them.
	if out.Required == nil || out.Defaults.LabelIDs == nil || out.FilterFields.Hidden == nil || out.FilterFields.Order == nil || out.View.Columns == nil {
		t.Fatal("nil slice in preferences")
	}
}

func TestNormalizePrefsEmptyColumnsAllowed(t *testing.T) {
	out, err := normalizePrefs(Prefs{View: PrefView{Columns: []string{}}}, prefEnvFixture(), true)
	if err != nil || len(out.View.Columns) != 0 {
		t.Fatalf("an explicit empty column list must be kept: %v %v", out.View.Columns, err)
	}
}

func TestMissingRequired(t *testing.T) {
	got := missingRequired([]string{"difficulty", "topic", "labels"}, map[string]bool{"topic": true})
	if !reflect.DeepEqual(got, []string{"difficulty", "labels"}) {
		t.Fatalf("%v", got)
	}
	if got := missingRequired(nil, nil); len(got) != 0 || got == nil {
		t.Fatalf("nothing required must give an empty, non-nil list: %v", got)
	}
}

func TestRequiredErrorCarriesFields(t *testing.T) {
	err := requiredError([]string{"topic"})
	var ae *apperror.AppError
	if !errors.As(err, &ae) || ae.Code != apperror.CodeQuestionBankFieldInvalid {
		t.Fatalf("wrong error: %v", err)
	}
}

func TestEnumCompileWithCustomValues(t *testing.T) {
	allowed := keysOf(mergeOptions(KindDifficulty, sampleDifficulty(), []optionRow{{Key: "expert", IsCustom: true, Name: "Expert", Position: 30}}), true)
	b := &builder{}
	sql, err := enumCompile("rq.difficulty", allowed)(b, "in", []string{"expert", "easy"})
	if err != nil || !strings.Contains(sql, "rq.difficulty = ANY($1::text[])") {
		t.Fatalf("%q %v", sql, err)
	}
	if _, err := enumCompile("rq.difficulty", allowed)(&builder{}, "in", []string{"expert; DROP TABLE x"}); err == nil {
		t.Fatal("injection-shaped value accepted")
	}
	if sql, err := enumCompile("rq.difficulty", allowed)(&builder{}, "not_in", []string{"expert"}); err != nil || !strings.Contains(sql, "IS NULL OR") {
		t.Fatalf("not_in must keep questions without a value: %q %v", sql, err)
	}
}
