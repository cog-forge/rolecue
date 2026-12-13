package qbank2

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// This file is the one place where a query is assembled dynamically (spec §4.1). Users never send SQL or
// column names: a filter names a registered field and an operator, and the field writes its own
// parameterised fragment. Everything else in the feature uses fixed SQL.

const (
	maxClauses        = 20
	maxDepth          = 3
	maxValuesPerClaus = 100

	// SQL fragments shared by status derivation (must match domain.ExpectedAnswerValid).
	rubricUsableSQL = `(r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = rq.owner_id))`
	answerValidSQL  = `(rq.expected_answer IS NOT NULL AND rq.expected_answer ~ '\S')`
	readySQL        = `(rq.is_active AND ` + rubricUsableSQL + ` AND ` + answerValidSQL + `)`
)

// Node is one filter AST node: exactly one of And, Or, Not or a field clause.
type Node struct {
	And    []Node   `json:"and,omitempty"`
	Or     []Node   `json:"or,omitempty"`
	Not    *Node    `json:"not,omitempty"`
	Field  string   `json:"field,omitempty"`
	Op     string   `json:"op,omitempty"`
	Values []string `json:"values,omitempty"`
}

func (n Node) isEmpty() bool {
	return len(n.And) == 0 && len(n.Or) == 0 && n.Not == nil && n.Field == ""
}

// SortSpec is one sort key.
type SortSpec struct {
	Field string `json:"field"`
	Dir   string `json:"dir"`
}

// SearchRequest is the body of POST /recruiter/question-bank/search.
type SearchRequest struct {
	Filter Node       `json:"filter"`
	Text   string     `json:"text"`
	Sort   []SortSpec `json:"sort"`
	Page   struct {
		Limit  int    `json:"limit"`
		Cursor string `json:"cursor"`
		// Offset jumps to a numbered page (offset = (page-1) * limit); the cursor is for "load more" lists.
		Offset int `json:"offset"`
	} `json:"page"`
}

// SearchResult is one page of results.
type SearchResult struct {
	Items      []WorkItem       `json:"items"`
	NextCursor *string          `json:"next_cursor"`
	Total      int64            `json:"total"`
	Counts     map[string]int64 `json:"counts"`
}

// FieldDescriptor is what the field registry endpoint returns for the filter UI.
type FieldDescriptor struct {
	Key       string   `json:"key"`
	Name      string   `json:"name"`
	Type      string   `json:"type" enums:"enum,multi_ref,ref,date,number,text,boolean,select,multi_select,url"`
	Operators []string `json:"operators"`
	Source    string   `json:"source" enums:"builtin,custom"`
	Pinned    bool     `json:"pinned"`
	// Hidden fields are left out of the filter UI by the account's choice; saved filters and RQL still use them.
	Hidden   bool          `json:"hidden"`
	Sortable bool          `json:"sortable"`
	Options  []FieldOption `json:"options,omitempty"`
}

type field struct {
	desc    FieldDescriptor
	compile func(b *builder, op string, vals []string) (string, error)
	// resolve maps a human value (RQL) to the stored value (label slug -> id). Nil keeps the value.
	resolve func(raw string) (string, bool)
}

// Registry maps field keys to their definitions for one owner.
type Registry struct {
	fields map[string]*field
	order  []string
}

func (r *Registry) add(f *field) {
	r.fields[f.desc.Key] = f
	r.order = append(r.order, f.desc.Key)
}

// Descriptors lists fields in display order.
func (r *Registry) Descriptors(pinned map[string]bool) []FieldDescriptor {
	out := make([]FieldDescriptor, 0, len(r.order))
	for _, k := range r.order {
		d := r.fields[k].desc
		d.Pinned = pinned[k]
		out = append(out, d)
	}
	return out
}

type builder struct {
	args []any
}

func (b *builder) arg(v any) string {
	b.args = append(b.args, v)
	return "$" + strconv.Itoa(len(b.args))
}

var (
	uuidRe   = regexp.MustCompile(`^[0-9a-fA-F-]{36}$`)
	withinRe = regexp.MustCompile(`^([0-9]{1,4})([dwmy])$`)
)

func parseUUIDs(vals []string) ([]uuid.UUID, error) {
	out := make([]uuid.UUID, 0, len(vals))
	for _, v := range vals {
		id, err := uuid.Parse(v)
		if err != nil {
			return nil, filterErr("invalid id value")
		}
		out = append(out, id)
	}
	return out, nil
}

func filterErr(msg string) error {
	return apperror.New(apperror.CodeQuestionBankFilterInvalid, msg)
}

func isNullOps(col, op string) (string, bool) {
	switch op {
	case "empty":
		return col + " IS NULL", true
	case "not_empty":
		return col + " IS NOT NULL", true
	}
	return "", false
}

func enumCompile(col string, allowed map[string]struct{}) func(*builder, string, []string) (string, error) {
	return func(b *builder, op string, vals []string) (string, error) {
		if s, ok := isNullOps(col, op); ok {
			return s, nil
		}
		for _, v := range vals {
			if _, ok := allowed[v]; !ok {
				return "", filterErr("unknown value " + v)
			}
		}
		switch op {
		case "in":
			return col + " = ANY(" + b.arg(vals) + "::text[])", nil
		case "not_in":
			return "(" + col + " IS NULL OR " + col + " <> ALL(" + b.arg(vals) + "::text[]))", nil
		}
		return "", filterErr("operator " + op + " is not supported here")
	}
}

func uuidCompile(col string) func(*builder, string, []string) (string, error) {
	return func(b *builder, op string, vals []string) (string, error) {
		if s, ok := isNullOps(col, op); ok {
			return s, nil
		}
		ids, err := parseUUIDs(vals)
		if err != nil {
			return "", err
		}
		switch op {
		case "in":
			return col + " = ANY(" + b.arg(ids) + "::uuid[])", nil
		case "not_in":
			return "(" + col + " IS NULL OR " + col + " <> ALL(" + b.arg(ids) + "::uuid[]))", nil
		}
		return "", filterErr("operator " + op + " is not supported here")
	}
}

func dateExprCompile(col string) func(*builder, string, []string) (string, error) {
	return func(b *builder, op string, vals []string) (string, error) {
		if s, ok := isNullOps(col, op); ok {
			return s, nil
		}
		parseDate := func(s string) (time.Time, bool, error) {
			if t, err := time.Parse(time.RFC3339, s); err == nil {
				return t, false, nil
			}
			if t, err := time.Parse("2006-01-02", s); err == nil {
				return t, true, nil
			}
			return time.Time{}, false, filterErr("invalid date " + s)
		}
		switch op {
		case "within_last":
			if len(vals) != 1 {
				return "", filterErr("within_last needs one value like 30d")
			}
			m := withinRe.FindStringSubmatch(vals[0])
			if m == nil {
				return "", filterErr("within_last must look like 30d, 12w, 6m or 1y")
			}
			n, _ := strconv.Atoi(m[1])
			unit := map[string]string{"d": "1 day", "w": "7 days", "m": "1 month", "y": "1 year"}[m[2]]
			return fmt.Sprintf("%s >= now() - (%s::int * interval '%s')", col, b.arg(n), unit), nil
		case "between":
			if len(vals) != 2 {
				return "", filterErr("between needs two dates")
			}
			from, _, err := parseDate(vals[0])
			if err != nil {
				return "", err
			}
			to, dateOnly, err := parseDate(vals[1])
			if err != nil {
				return "", err
			}
			if dateOnly {
				to = to.AddDate(0, 0, 1)
			}
			return fmt.Sprintf("(%s >= %s AND %s < %s)", col, b.arg(from), col, b.arg(to)), nil
		case "gte", "gt", "lte", "lt":
			if len(vals) != 1 {
				return "", filterErr(op + " needs one date")
			}
			t, dateOnly, err := parseDate(vals[0])
			if err != nil {
				return "", err
			}
			cmp := map[string]string{"gte": ">=", "gt": ">", "lte": "<=", "lt": "<"}[op]
			if dateOnly && (op == "lte" || op == "gt") {
				t = t.AddDate(0, 0, 1)
				cmp = map[string]string{"lte": "<", "gt": ">="}[op]
			}
			return fmt.Sprintf("%s %s %s", col, cmp, b.arg(t)), nil
		}
		return "", filterErr("operator " + op + " is not supported for dates")
	}
}

func numberCompile(col string) func(*builder, string, []string) (string, error) {
	return func(b *builder, op string, vals []string) (string, error) {
		if s, ok := isNullOps(col, op); ok {
			return s, nil
		}
		nums := make([]float64, 0, len(vals))
		for _, v := range vals {
			f, err := strconv.ParseFloat(v, 64)
			if err != nil {
				return "", filterErr("invalid number " + v)
			}
			nums = append(nums, f)
		}
		if op == "between" {
			if len(nums) != 2 {
				return "", filterErr("between needs two numbers")
			}
			return fmt.Sprintf("(%s >= %s AND %s <= %s)", col, b.arg(nums[0]), col, b.arg(nums[1])), nil
		}
		cmp, ok := map[string]string{"eq": "=", "ne": "<>", "gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[op]
		if !ok || len(nums) != 1 {
			return "", filterErr("operator " + op + " needs one number")
		}
		return fmt.Sprintf("%s %s %s", col, cmp, b.arg(nums[0])), nil
	}
}

func textCompile(col string) func(*builder, string, []string) (string, error) {
	return func(b *builder, op string, vals []string) (string, error) {
		if s, ok := isNullOps(col, op); ok {
			return s, nil
		}
		if len(vals) != 1 {
			return "", filterErr(op + " needs one value")
		}
		switch op {
		case "eq":
			return col + " = " + b.arg(vals[0]), nil
		case "ne":
			return "(" + col + " IS NULL OR " + col + " <> " + b.arg(vals[0]) + ")", nil
		case "contains":
			return col + " ILIKE " + b.arg("%"+questiontext.EscapeLike(vals[0])+"%"), nil
		}
		return "", filterErr("operator " + op + " is not supported for text")
	}
}

func labelsCompile(b *builder, op string, vals []string) (string, error) {
	exists := `EXISTS (SELECT 1 FROM public.reusable_question_labels x WHERE x.question_id = rq.id`
	switch op {
	case "empty":
		return `NOT ` + exists + `)`, nil
	case "not_empty":
		return exists + `)`, nil
	}
	ids, err := parseUUIDs(vals)
	if err != nil {
		return "", err
	}
	switch op {
	case "in":
		return exists + ` AND x.label_id = ANY(` + b.arg(ids) + `::uuid[]))`, nil
	case "not_in":
		return `NOT ` + exists + ` AND x.label_id = ANY(` + b.arg(ids) + `::uuid[]))`, nil
	case "all":
		return `(SELECT count(DISTINCT x.label_id) FROM public.reusable_question_labels x WHERE x.question_id = rq.id AND x.label_id = ANY(` +
			b.arg(ids) + `::uuid[])) = ` + strconv.Itoa(len(ids)), nil
	}
	return "", filterErr("operator " + op + " is not supported for labels")
}

func topicCompile(b *builder, op string, vals []string) (string, error) {
	if s, ok := isNullOps("rq.topic_id", op); ok {
		return s, nil
	}
	ids, err := parseUUIDs(vals)
	if err != nil {
		return "", err
	}
	match := `EXISTS (SELECT 1 FROM public.question_topics t0 JOIN public.question_topics sel ON sel.id = ANY(` + b.arg(ids) +
		`::uuid[]) WHERE t0.id = rq.topic_id AND (t0.id = sel.id OR t0.path LIKE sel.path || '/%'))`
	switch op {
	case "in":
		return match, nil
	case "not_in":
		return "NOT " + match, nil
	}
	return "", filterErr("operator " + op + " is not supported for topics")
}

// statusCompile builds the status clause. custom holds the account's custom status keys.
func statusCompile(custom map[string]struct{}) func(*builder, string, []string) (string, error) {
	return func(b *builder, op string, vals []string) (string, error) {
		parts := make([]string, 0, len(vals))
		for _, v := range vals {
			switch v {
			case StatusArchived:
				parts = append(parts, "NOT rq.is_active")
			case StatusReady:
				parts = append(parts, "("+readySQL+" AND rq.status_key IS NULL)")
			case StatusDraft:
				parts = append(parts, "(rq.is_active AND NOT "+readySQL+" AND rq.status_key IS NULL)")
			default:
				if _, ok := custom[v]; !ok {
					return "", filterErr("unknown status " + v)
				}
				parts = append(parts, "(rq.is_active AND rq.status_key = "+b.arg(v)+")")
			}
		}
		if len(parts) == 0 {
			return "", filterErr("status needs a value")
		}
		any := "(" + strings.Join(parts, " OR ") + ")"
		switch op {
		case "in":
			return any, nil
		case "not_in":
			return "NOT " + any, nil
		}
		return "", filterErr("operator " + op + " is not supported for status")
	}
}

func customCompile(def FieldDefinition) func(*builder, string, []string) (string, error) {
	get := func(b *builder) string { return "(rq.custom_fields ->> " + b.arg(def.Key) + ")" }
	switch def.Type {
	case "select":
		allowed := map[string]struct{}{}
		for _, o := range def.Options {
			allowed[o.ID] = struct{}{}
		}
		return func(b *builder, op string, vals []string) (string, error) {
			key := b.arg(def.Key)
			col := "(rq.custom_fields ->> " + key + ")"
			switch op {
			case "empty":
				return col + " IS NULL", nil
			case "not_empty":
				return col + " IS NOT NULL", nil
			}
			for _, v := range vals {
				if _, ok := allowed[v]; !ok {
					return "", filterErr("unknown option " + v)
				}
			}
			switch op {
			case "in":
				return col + " = ANY(" + b.arg(vals) + "::text[])", nil
			case "not_in":
				return "(" + col + " IS NULL OR " + col + " <> ALL(" + b.arg(vals) + "::text[]))", nil
			}
			return "", filterErr("operator " + op + " is not supported here")
		}
	case "multi_select":
		return func(b *builder, op string, vals []string) (string, error) {
			col := "(rq.custom_fields -> " + b.arg(def.Key) + ")"
			switch op {
			case "empty":
				return "(" + col + " IS NULL OR " + col + " = '[]'::jsonb)", nil
			case "not_empty":
				return "(" + col + " IS NOT NULL AND " + col + " <> '[]'::jsonb)", nil
			case "in":
				return col + " ?| " + b.arg(vals) + "::text[]", nil
			case "all":
				return col + " ?& " + b.arg(vals) + "::text[]", nil
			case "not_in":
				return "(" + col + " IS NULL OR NOT (" + col + " ?| " + b.arg(vals) + "::text[]))", nil
			}
			return "", filterErr("operator " + op + " is not supported here")
		}
	case "number":
		return func(b *builder, op string, vals []string) (string, error) {
			return numberCompile("(rq.custom_fields ->> "+b.arg(def.Key)+")::numeric")(b, op, vals)
		}
	case "date":
		return func(b *builder, op string, vals []string) (string, error) {
			return dateExprCompile("(rq.custom_fields ->> "+b.arg(def.Key)+")::timestamptz")(b, op, vals)
		}
	case "boolean":
		return func(b *builder, op string, vals []string) (string, error) {
			col := get(b)
			switch op {
			case "empty":
				return col + " IS NULL", nil
			case "not_empty":
				return col + " IS NOT NULL", nil
			case "eq":
				if len(vals) == 1 && (vals[0] == "true" || vals[0] == "false") {
					return col + " = " + b.arg(vals[0]), nil
				}
			}
			return "", filterErr("boolean fields accept eq true or false")
		}
	default: // text, url
		return func(b *builder, op string, vals []string) (string, error) {
			return textCompile(get(b))(b, op, vals)
		}
	}
}

func customOperators(t string) []string {
	switch t {
	case "select":
		return []string{"in", "not_in", "empty", "not_empty"}
	case "multi_select":
		return []string{"in", "all", "not_in", "empty", "not_empty"}
	case "number":
		return []string{"eq", "ne", "gt", "gte", "lt", "lte", "between", "empty", "not_empty"}
	case "date":
		return []string{"between", "within_last", "gte", "lte", "empty", "not_empty"}
	case "boolean":
		return []string{"eq", "empty", "not_empty"}
	default:
		return []string{"contains", "eq", "ne", "empty", "not_empty"}
	}
}

// BuildRegistry assembles built-in fields, the owner's labels/levels (for value resolution) and custom fields.
func BuildRegistry(defs []FieldDefinition, labels []Label, sets OptionSets) *Registry {
	r := &Registry{fields: map[string]*field{}}
	difficulties := keysOf(sets[KindDifficulty], true)
	types := keysOf(sets[KindQuestionType], true)
	customStatuses := map[string]struct{}{}
	for _, o := range sets[KindStatus] {
		if !o.System {
			customStatuses[o.Key] = struct{}{}
		}
	}
	levelKeys := keysOf(sets[KindSeniority], true)
	sources := map[string]struct{}{"manual": {}, "job_posting": {}, "practice_interview": {}}

	labelByName := map[string]string{}
	for _, l := range labels {
		labelByName[strings.ToLower(l.Slug)] = l.ID.String()
		labelByName[strings.ToLower(l.Name)] = l.ID.String()
	}
	lookup := func(m map[string]string) func(string) (string, bool) {
		return func(raw string) (string, bool) {
			if uuidRe.MatchString(raw) {
				return raw, true
			}
			v, ok := m[strings.ToLower(raw)]
			return v, ok
		}
	}
	enumOps := []string{"in", "not_in", "empty", "not_empty"}

	r.add(&field{desc: FieldDescriptor{Key: "status", Name: "Status", Type: "enum", Operators: []string{"in", "not_in"}, Source: "builtin",
		Options: descriptors(sets[KindStatus])},
		compile: statusCompile(customStatuses), resolve: byNameLookup(sets[KindStatus])})
	r.add(&field{desc: FieldDescriptor{Key: "labels", Name: "Labels", Type: "multi_ref", Operators: []string{"in", "all", "not_in", "empty", "not_empty"}, Source: "builtin"},
		compile: labelsCompile, resolve: lookup(labelByName)})
	r.add(&field{desc: FieldDescriptor{Key: "difficulty", Name: "Difficulty", Type: "enum", Operators: enumOps, Source: "builtin",
		Options: descriptors(sets[KindDifficulty])},
		compile: enumCompile("rq.difficulty", difficulties), resolve: byNameLookup(sets[KindDifficulty])})
	r.add(&field{desc: FieldDescriptor{Key: "question_type", Name: "Question type", Type: "enum", Operators: enumOps, Source: "builtin",
		Options: descriptors(sets[KindQuestionType])},
		compile: enumCompile("rq.question_type", types), resolve: byNameLookup(sets[KindQuestionType])})
	r.add(&field{desc: FieldDescriptor{Key: "level", Name: "Seniority level", Type: "ref", Operators: enumOps, Source: "builtin"},
		compile: levelCompile(levelKeys), resolve: levelResolve(sets[KindSeniority])})
	r.add(&field{desc: FieldDescriptor{Key: "topic", Name: "Topic", Type: "ref", Operators: []string{"in", "not_in", "empty", "not_empty"}, Source: "builtin"},
		compile: topicCompile})
	r.add(&field{desc: FieldDescriptor{Key: "scoring_guide", Name: "Scoring guide", Type: "ref", Operators: enumOps, Source: "builtin"},
		compile: uuidCompile("rq.rubric_id")})
	r.add(&field{desc: FieldDescriptor{Key: "source", Name: "Source", Type: "enum", Operators: []string{"in", "not_in"}, Source: "builtin",
		Options: []FieldOption{{ID: "manual", Label: "Manual"}, {ID: "job_posting", Label: "Job posting"}, {ID: "practice_interview", Label: "Practice interview"}}},
		compile: enumCompile("rq.source_type", sources)})
	r.add(&field{desc: FieldDescriptor{Key: "created", Name: "Created", Type: "date", Operators: []string{"between", "within_last", "gte", "lte"}, Source: "builtin", Sortable: true},
		compile: dateExprCompile("rq.created_at")})
	r.add(&field{desc: FieldDescriptor{Key: "updated", Name: "Updated", Type: "date", Operators: []string{"between", "within_last", "gte", "lte"}, Source: "builtin", Sortable: true},
		compile: dateExprCompile("rq.updated_at")})
	r.add(&field{desc: FieldDescriptor{Key: "used", Name: "Times imported", Type: "number", Operators: []string{"eq", "gt", "gte", "lt", "lte", "between"}, Source: "builtin", Sortable: true},
		compile: numberCompile("rq.import_count")})
	r.add(&field{desc: FieldDescriptor{Key: "answer_time", Name: "Answer time (s)", Type: "number", Operators: []string{"eq", "gt", "gte", "lt", "lte", "between", "empty", "not_empty"}, Source: "builtin"},
		compile: numberCompile("rq.answer_time_seconds")})
	for _, def := range defs {
		if def.ArchivedAt != nil {
			continue
		}
		d := def
		r.add(&field{desc: FieldDescriptor{Key: "cf." + d.Key, Name: d.Name, Type: d.Type, Operators: customOperators(d.Type), Source: "custom", Options: d.Options},
			compile: customCompile(d)})
	}
	return r
}

type sortDef struct {
	expr string
	cast string
}

var sortDefs = map[string]sortDef{
	"updated": {"rq.updated_at", "timestamptz"},
	"created": {"rq.created_at", "timestamptz"},
	"key":     {"rq.number", "bigint"},
	"used":    {"rq.import_count", "bigint"},
}

// Validate walks the AST enforcing the limits and returns the number of clauses.
func (r *Registry) Validate(n Node) error {
	count := 0
	var walk func(Node, int) error
	walk = func(n Node, depth int) error {
		if depth > maxDepth {
			return filterErr("filter is nested too deeply")
		}
		switch {
		case len(n.And) > 0:
			for _, c := range n.And {
				if err := walk(c, depth+1); err != nil {
					return err
				}
			}
		case len(n.Or) > 0:
			for _, c := range n.Or {
				if err := walk(c, depth+1); err != nil {
					return err
				}
			}
		case n.Not != nil:
			return walk(*n.Not, depth+1)
		case n.Field != "":
			count++
			if count > maxClauses {
				return filterErr("too many filter clauses")
			}
			f, ok := r.fields[n.Field]
			if !ok {
				return filterErr("unknown field " + n.Field)
			}
			allowed := false
			for _, op := range f.desc.Operators {
				if op == n.Op {
					allowed = true
				}
			}
			if !allowed {
				return filterErr("operator " + n.Op + " is not available for " + n.Field)
			}
			if len(n.Values) > maxValuesPerClaus {
				return filterErr("too many values in one clause")
			}
		default:
			return filterErr("empty filter clause")
		}
		return nil
	}
	if n.isEmpty() {
		return nil
	}
	return walk(n, 0)
}

func (r *Registry) compile(b *builder, n Node) (string, error) {
	switch {
	case n.isEmpty():
		return "TRUE", nil
	case len(n.And) > 0 || len(n.Or) > 0:
		list, sep := n.And, " AND "
		if len(n.Or) > 0 {
			list, sep = n.Or, " OR "
		}
		parts := make([]string, 0, len(list))
		for _, c := range list {
			s, err := r.compile(b, c)
			if err != nil {
				return "", err
			}
			parts = append(parts, s)
		}
		return "(" + strings.Join(parts, sep) + ")", nil
	case n.Not != nil:
		s, err := r.compile(b, *n.Not)
		if err != nil {
			return "", err
		}
		return "NOT (" + s + ")", nil
	default:
		f := r.fields[n.Field]
		return f.compile(b, n.Op, n.Values)
	}
}

// mentionsField reports whether the AST has a clause on the field (used for the implicit "hide archived").
func mentionsField(n Node, key string) bool {
	if n.Field == key {
		return true
	}
	for _, c := range n.And {
		if mentionsField(c, key) {
			return true
		}
	}
	for _, c := range n.Or {
		if mentionsField(c, key) {
			return true
		}
	}
	return n.Not != nil && mentionsField(*n.Not, key)
}

// stripField removes every clause on one field (for facet counts: all other clauses stay applied).
func stripField(n Node, key string) Node {
	switch {
	case n.Field != "":
		if n.Field == key {
			return Node{}
		}
		return n
	case n.Not != nil:
		inner := stripField(*n.Not, key)
		if inner.isEmpty() {
			return Node{}
		}
		return Node{Not: &inner}
	case len(n.And) > 0 || len(n.Or) > 0:
		list := n.And
		if len(n.Or) > 0 {
			list = n.Or
		}
		kept := make([]Node, 0, len(list))
		for _, c := range list {
			if s := stripField(c, key); !s.isEmpty() {
				kept = append(kept, s)
			}
		}
		if len(kept) == 0 {
			return Node{}
		}
		if len(n.Or) > 0 {
			return Node{Or: kept}
		}
		return Node{And: kept}
	}
	return n
}

var keyTextRe = regexp.MustCompile(`(?i)^qb-(\d{1,12})$`)

type whereClause struct {
	sql  string
	args []any
}

// buildWhere compiles filter + free text into one WHERE fragment for the owner ($1).
func (r *Registry) buildWhere(ownerID uuid.UUID, filter Node, text string, hideArchived bool) (whereClause, error) {
	if err := r.Validate(filter); err != nil {
		return whereClause{}, err
	}
	b := &builder{args: []any{ownerID}}
	parts := []string{"rq.owner_id = $1"}
	if hideArchived {
		parts = append(parts, "rq.is_active")
	}
	if !filter.isEmpty() {
		s, err := r.compile(b, filter)
		if err != nil {
			return whereClause{}, err
		}
		parts = append(parts, s)
	}
	if t := strings.TrimSpace(text); t != "" {
		if len([]rune(t)) > 200 {
			return whereClause{}, filterErr("search text is too long")
		}
		if m := keyTextRe.FindStringSubmatch(t); m != nil {
			n, _ := strconv.ParseInt(m[1], 10, 64)
			parts = append(parts, "rq.number = "+b.arg(n))
		} else {
			p := b.arg("%" + questiontext.EscapeLike(t) + "%")
			parts = append(parts, "(rq.content ILIKE "+p+" OR rq.expected_answer ILIKE "+p+" OR rq.private_notes ILIKE "+p+")")
		}
	}
	return whereClause{sql: strings.Join(parts, " AND "), args: b.args}, nil
}

type cursor struct {
	V  string `json:"v"`
	ID string `json:"id"`
}

func encodeCursor(c cursor) string {
	raw, _ := json.Marshal(c)
	return base64.RawURLEncoding.EncodeToString(raw)
}

func decodeCursor(s string) (cursor, error) {
	var c cursor
	raw, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil || json.Unmarshal(raw, &c) != nil {
		return c, filterErr("invalid cursor")
	}
	return c, nil
}

// Search runs one filtered, keyset-paginated page.
func (s *Service) Search(ctx context.Context, ownerID uuid.UUID, req SearchRequest) (SearchResult, error) {
	if s.cache == nil {
		return s.searchUncached(ctx, ownerID, req)
	}
	key := fmt.Sprintf("qb2:search:%s:o%d:g%d:rg%d:ro%d:%s",
		ownerID.String(),
		s.cache.Epoch(cache.NSQBankOwner(ownerID)),
		s.cache.Epoch(cache.NSQBankGlobal()),
		s.cache.Epoch(cache.NSRubricsGlobal()),
		s.cache.Epoch(cache.NSRubricsOwner(ownerID)),
		cache.HashKey(req),
	)
	return cache.GetOrLoad(ctx, s.cache, key, 60*time.Second, func(loadCtx context.Context) (SearchResult, error) {
		return s.searchUncached(loadCtx, ownerID, req)
	})
}

func (s *Service) searchUncached(ctx context.Context, ownerID uuid.UUID, req SearchRequest) (SearchResult, error) {
	reg, err := s.registry(ctx, ownerID)
	if err != nil {
		return SearchResult{}, err
	}
	where, err := reg.buildWhere(ownerID, req.Filter, req.Text, !mentionsField(req.Filter, "status"))
	if err != nil {
		return SearchResult{}, err
	}

	sortKey, dir := "updated", "DESC"
	if len(req.Sort) > 0 {
		if _, ok := sortDefs[req.Sort[0].Field]; !ok {
			return SearchResult{}, filterErr("cannot sort by " + req.Sort[0].Field)
		}
		sortKey = req.Sort[0].Field
		if strings.EqualFold(req.Sort[0].Dir, "asc") {
			dir = "ASC"
		}
	}
	sd := sortDefs[sortKey]
	limit := req.Page.Limit
	if limit <= 0 {
		limit = 50
	}
	if limit > 100 {
		limit = 100
	}

	b := &builder{args: append([]any{}, where.args...)}
	cond := where.sql
	if req.Page.Cursor != "" {
		c, err := decodeCursor(req.Page.Cursor)
		if err != nil {
			return SearchResult{}, err
		}
		id, perr := uuid.Parse(c.ID)
		if perr != nil {
			return SearchResult{}, filterErr("invalid cursor")
		}
		op := "<"
		if dir == "ASC" {
			op = ">"
		}
		cond += fmt.Sprintf(" AND (%s, rq.id) %s (%s::%s, %s::uuid)", sd.expr, op, b.arg(c.V), sd.cast, b.arg(id))
	}
	order := fmt.Sprintf("%s %s, rq.id %s", sd.expr, dir, dir)
	sql := workItemSelect + " WHERE " + cond + " ORDER BY " + order + " LIMIT " + b.arg(limit+1)
	if req.Page.Cursor == "" && req.Page.Offset > 0 {
		offset := min(req.Page.Offset, 100000)
		sql += " OFFSET " + b.arg(offset)
	}

	items, sortVals, err := s.store.queryItems(ctx, sql, b.args)
	if err != nil {
		return SearchResult{}, err
	}
	res := SearchResult{Items: items}
	if len(items) > limit {
		res.Items = items[:limit]
		last := res.Items[limit-1]
		next := encodeCursor(cursor{V: sortVals[limit-1], ID: last.ID.String()})
		res.NextCursor = &next
	}
	if res.Items == nil {
		res.Items = []WorkItem{}
	}

	total, err := s.store.count(ctx, "SELECT count(*) FROM public.reusable_questions rq LEFT JOIN public.rubrics r ON r.id = rq.rubric_id WHERE "+where.sql, where.args)
	if err != nil {
		return SearchResult{}, err
	}
	res.Total = total
	res.Counts, err = s.store.statusCounts(ctx, ownerID)
	return res, err
}

// FieldOptions returns facet values with counts for one field, applying every other active clause.
func (s *Service) FieldOptions(ctx context.Context, ownerID uuid.UUID, key, search string, filter Node) ([]FieldOption, []int64, error) {
	reg, err := s.registry(ctx, ownerID)
	if err != nil {
		return nil, nil, err
	}
	f, ok := reg.fields[key]
	if !ok {
		return nil, nil, filterErr("unknown field " + key)
	}
	where, err := reg.buildWhere(ownerID, stripField(filter, key), "", key != "status" && !mentionsField(filter, "status"))
	if err != nil {
		return nil, nil, err
	}
	search = strings.TrimSpace(search)
	opts, counts, err := s.store.facet(ctx, ownerID, f, where, search)
	if err != nil {
		return nil, nil, err
	}
	if kind, ok := optionKindOfField[key]; ok {
		sets, err := s.loadOptionSets(ctx, s.pool, ownerID)
		if err != nil {
			return nil, nil, err
		}
		opts, counts = facetFromOptions(sets[kind], opts, counts, search)
	}
	return opts, counts, nil
}

// optionKindOfField maps the filter fields that draw their values from a configurable list.
var optionKindOfField = map[string]string{"status": KindStatus, "difficulty": KindDifficulty, "question_type": KindQuestionType, "level": KindSeniority}

// facetFromOptions lists every visible value of a configurable list in its configured order with its count.
// A hidden value stays listed only while questions still hold it, so a filter never loses a bucket.
func facetFromOptions(list []Option, used []FieldOption, usedCounts []int64, search string) ([]FieldOption, []int64) {
	n := map[string]int64{}
	for i, u := range used {
		n[u.ID] = usedCounts[i]
	}
	q := strings.ToLower(search)
	opts := make([]FieldOption, 0, len(list))
	counts := make([]int64, 0, len(list))
	for _, o := range list {
		if o.Hidden && n[o.Key] == 0 {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(o.Name), q) {
			continue
		}
		opts = append(opts, FieldOption{ID: o.Key, Label: o.Name, Color: o.Color})
		counts = append(counts, n[o.Key])
	}
	return opts, counts
}

// levelCompile accepts only the account's own seniority levels (system levels and its custom ones).
func levelCompile(allowed map[string]struct{}) func(*builder, string, []string) (string, error) {
	inner := uuidCompile("rq.level_id")
	return func(b *builder, op string, vals []string) (string, error) {
		for _, v := range vals {
			if _, ok := allowed[strings.ToLower(v)]; !ok {
				return "", filterErr("unknown seniority level " + v)
			}
		}
		return inner(b, op, vals)
	}
}

// levelResolve maps a typed level (id or display name) to the level id.
func levelResolve(list []Option) func(string) (string, bool) {
	byName := byNameLookup(list)
	return func(raw string) (string, bool) {
		if uuidRe.MatchString(raw) {
			return raw, true
		}
		return byName(raw)
	}
}
