package qbank2

import (
	"context"
	"strconv"
	"strings"
	"unicode"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// RQL is a small query language over the same filter AST as the Basic panel (spec §4.5):
//
//	labels in (go, concurrency) AND difficulty = hard AND updated >= -30d ORDER BY used DESC
//
// A hand-written recursive-descent parser turns it into a Node, so Basic, Advanced and RQL share one
// backend path. Errors carry the column of the first problem.

type rqlTokKind int

const (
	tkEOF rqlTokKind = iota
	tkIdent
	tkString
	tkNumber
	tkRelDate
	tkOp
	tkLParen
	tkRParen
	tkComma
)

type rqlTok struct {
	kind rqlTokKind
	text string
	col  int // 1-based
}

// RQLError is a syntax or semantic error with a position.
type RQLError struct {
	Col     int    `json:"col"`
	Message string `json:"message"`
}

func (e *RQLError) Error() string { return e.Message }

func rqlErr(col int, msg string) error {
	return apperror.New(apperror.CodeRQLSyntaxError, "col "+strconv.Itoa(col)+": "+msg).WithDetails(RQLError{Col: col, Message: msg})
}

func tokenize(src string) ([]rqlTok, error) {
	runes := []rune(src)
	var out []rqlTok
	i := 0
	for i < len(runes) {
		ch := runes[i]
		col := i + 1
		switch {
		case unicode.IsSpace(ch):
			i++
		case ch == '(':
			out = append(out, rqlTok{tkLParen, "(", col})
			i++
		case ch == ')':
			out = append(out, rqlTok{tkRParen, ")", col})
			i++
		case ch == ',':
			out = append(out, rqlTok{tkComma, ",", col})
			i++
		case ch == '"' || ch == '\'':
			quote := ch
			j := i + 1
			var sb strings.Builder
			for j < len(runes) && runes[j] != quote {
				sb.WriteRune(runes[j])
				j++
			}
			if j >= len(runes) {
				return nil, rqlErr(col, "unterminated string")
			}
			out = append(out, rqlTok{tkString, sb.String(), col})
			i = j + 1
		case ch == '=' || ch == '~':
			out = append(out, rqlTok{tkOp, string(ch), col})
			i++
		case ch == '!':
			if i+1 < len(runes) && runes[i+1] == '=' {
				out = append(out, rqlTok{tkOp, "!=", col})
				i += 2
			} else {
				return nil, rqlErr(col, "expected != after !")
			}
		case ch == '>' || ch == '<':
			if i+1 < len(runes) && runes[i+1] == '=' {
				out = append(out, rqlTok{tkOp, string(ch) + "=", col})
				i += 2
			} else {
				out = append(out, rqlTok{tkOp, string(ch), col})
				i++
			}
		case ch == '-' && i+1 < len(runes) && unicode.IsDigit(runes[i+1]):
			j := i + 1
			for j < len(runes) && unicode.IsDigit(runes[j]) {
				j++
			}
			if j < len(runes) && strings.ContainsRune("dwmy", runes[j]) {
				out = append(out, rqlTok{tkRelDate, string(runes[i+1 : j+1]), col})
				i = j + 1
			} else {
				out = append(out, rqlTok{tkNumber, string(runes[i:j]), col})
				i = j
			}
		case unicode.IsLetter(ch) || unicode.IsDigit(ch) || ch == '_' || ch == '.' || ch == '#' || ch == '+':
			j := i
			for j < len(runes) && (unicode.IsLetter(runes[j]) || unicode.IsDigit(runes[j]) || strings.ContainsRune("_.-#+/", runes[j])) {
				j++
			}
			text := string(runes[i:j])
			kind := tkIdent
			if _, err := parseNumberText(text); err == nil {
				kind = tkNumber
			}
			out = append(out, rqlTok{kind, text, col})
			i = j
		default:
			return nil, rqlErr(col, "unexpected character "+string(ch))
		}
	}
	out = append(out, rqlTok{tkEOF, "", len(runes) + 1})
	return out, nil
}

func parseNumberText(s string) (float64, error) {
	if s == "" {
		return 0, errNotNumber
	}
	dot := false
	for i, r := range s {
		switch {
		case r == '-' && i == 0 && len(s) > 1:
		case r == '.' && !dot && i > 0:
			dot = true
		case r >= '0' && r <= '9':
		default:
			return 0, errNotNumber
		}
	}
	return 1, nil
}

type notNumber struct{}

func (notNumber) Error() string { return "not a number" }

var errNotNumber error = notNumber{}

// RQLResult is the parsed query.
type RQLResult struct {
	Filter Node       `json:"filter"`
	Sort   []SortSpec `json:"sort"`
}

type rqlParser struct {
	toks []rqlTok
	pos  int
	reg  *Registry
}

func (p *rqlParser) peek() rqlTok { return p.toks[p.pos] }
func (p *rqlParser) next() rqlTok {
	t := p.toks[p.pos]
	if t.kind != tkEOF {
		p.pos++
	}
	return t
}

func (p *rqlParser) isKeyword(t rqlTok, kw string) bool {
	return t.kind == tkIdent && strings.EqualFold(t.text, kw)
}

func (p *rqlParser) parse() (RQLResult, error) {
	var res RQLResult
	if p.peek().kind == tkEOF {
		return res, nil
	}
	n, err := p.parseOr()
	if err != nil {
		return res, err
	}
	res.Filter = n
	if p.isKeyword(p.peek(), "ORDER") {
		p.next()
		if !p.isKeyword(p.peek(), "BY") {
			return res, rqlErr(p.peek().col, "expected BY after ORDER")
		}
		p.next()
		for {
			t := p.next()
			if t.kind != tkIdent {
				return res, rqlErr(t.col, "expected a field to sort by")
			}
			if _, ok := sortDefs[t.text]; !ok {
				return res, rqlErr(t.col, "cannot sort by "+t.text+" (use updated, created, key or used)")
			}
			dir := "desc"
			if p.isKeyword(p.peek(), "ASC") || p.isKeyword(p.peek(), "DESC") {
				dir = strings.ToLower(p.next().text)
			}
			res.Sort = append(res.Sort, SortSpec{Field: t.text, Dir: dir})
			if p.peek().kind == tkComma {
				p.next()
				continue
			}
			break
		}
	}
	if t := p.peek(); t.kind != tkEOF {
		return res, rqlErr(t.col, "unexpected "+quoteTok(t))
	}
	return res, nil
}

func quoteTok(t rqlTok) string {
	if t.kind == tkEOF {
		return "end of query"
	}
	return "\"" + t.text + "\""
}

func (p *rqlParser) parseOr() (Node, error) {
	first, err := p.parseAnd()
	if err != nil {
		return Node{}, err
	}
	list := []Node{first}
	for p.isKeyword(p.peek(), "OR") {
		p.next()
		n, err := p.parseAnd()
		if err != nil {
			return Node{}, err
		}
		list = append(list, n)
	}
	if len(list) == 1 {
		return first, nil
	}
	return Node{Or: list}, nil
}

func (p *rqlParser) parseAnd() (Node, error) {
	first, err := p.parseFactor()
	if err != nil {
		return Node{}, err
	}
	list := []Node{first}
	for p.isKeyword(p.peek(), "AND") {
		p.next()
		n, err := p.parseFactor()
		if err != nil {
			return Node{}, err
		}
		list = append(list, n)
	}
	if len(list) == 1 {
		return first, nil
	}
	return Node{And: list}, nil
}

func (p *rqlParser) parseFactor() (Node, error) {
	t := p.peek()
	if p.isKeyword(t, "NOT") {
		p.next()
		inner, err := p.parseFactor()
		if err != nil {
			return Node{}, err
		}
		return Node{Not: &inner}, nil
	}
	if t.kind == tkLParen {
		p.next()
		n, err := p.parseOr()
		if err != nil {
			return Node{}, err
		}
		if c := p.next(); c.kind != tkRParen {
			return Node{}, rqlErr(c.col, "expected )")
		}
		return n, nil
	}
	return p.parseClause()
}

func (p *rqlParser) fieldNames() []string {
	names := make([]string, 0, len(p.reg.order))
	names = append(names, p.reg.order...)
	return names
}

func suggestName(bad string, names []string) string {
	bad = strings.ToLower(bad)
	best, bestScore := "", 1<<30
	for _, n := range names {
		d := levenshtein(bad, strings.ToLower(n))
		if strings.HasPrefix(strings.ToLower(n), bad) {
			d = 0
		}
		if d < bestScore {
			best, bestScore = n, d
		}
	}
	if bestScore <= 3 {
		return best
	}
	return ""
}

func levenshtein(a, b string) int {
	ra, rb := []rune(a), []rune(b)
	prev := make([]int, len(rb)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ra); i++ {
		cur := make([]int, len(rb)+1)
		cur[0] = i
		for j := 1; j <= len(rb); j++ {
			cost := 1
			if ra[i-1] == rb[j-1] {
				cost = 0
			}
			cur[j] = min(prev[j]+1, cur[j-1]+1, prev[j-1]+cost)
		}
		prev = cur
	}
	return prev[len(rb)]
}

func (p *rqlParser) parseValue() (rqlTok, error) {
	t := p.next()
	switch t.kind {
	case tkIdent, tkString, tkNumber, tkRelDate:
		return t, nil
	}
	return t, rqlErr(t.col, "expected a value, found "+quoteTok(t))
}

func (p *rqlParser) resolveValue(f *field, t rqlTok) (string, error) {
	if f.resolve == nil {
		return t.text, nil
	}
	v, ok := f.resolve(t.text)
	if !ok {
		return "", rqlErr(t.col, "unknown "+strings.ToLower(f.desc.Name)+" \""+t.text+"\"")
	}
	return v, nil
}

func (p *rqlParser) parseClause() (Node, error) {
	ft := p.next()
	if ft.kind != tkIdent {
		return Node{}, rqlErr(ft.col, "expected a field name, found "+quoteTok(ft))
	}
	key := strings.ToLower(ft.text)
	if strings.HasPrefix(key, "cf.") {
		key = ft.text
	}
	f, ok := p.reg.fields[key]
	if !ok {
		msg := "unknown field \"" + ft.text + "\""
		if s := suggestName(ft.text, p.fieldNames()); s != "" {
			msg += " — did you mean \"" + s + "\"?"
		}
		return Node{}, rqlErr(ft.col, msg)
	}
	opTok := p.next()
	listLike := f.desc.Type == "enum" || f.desc.Type == "ref" || f.desc.Type == "multi_ref" || f.desc.Type == "select" || f.desc.Type == "multi_select"
	clause := Node{Field: f.desc.Key}

	switch {
	case p.isKeyword(opTok, "IS"):
		not := false
		if p.isKeyword(p.peek(), "NOT") {
			p.next()
			not = true
		}
		if e := p.next(); !p.isKeyword(e, "EMPTY") {
			return Node{}, rqlErr(e.col, "expected EMPTY")
		}
		clause.Op = "empty"
		if not {
			clause.Op = "not_empty"
		}
		return clause, nil
	case p.isKeyword(opTok, "IN") || p.isKeyword(opTok, "NOT") || p.isKeyword(opTok, "ALL"):
		op := "in"
		if p.isKeyword(opTok, "ALL") {
			op = "all"
		}
		if p.isKeyword(opTok, "NOT") {
			if in := p.next(); !p.isKeyword(in, "IN") {
				return Node{}, rqlErr(in.col, "expected IN after NOT")
			}
			op = "not_in"
		}
		if l := p.next(); l.kind != tkLParen {
			return Node{}, rqlErr(l.col, "expected ( after IN")
		}
		for {
			v, err := p.parseValue()
			if err != nil {
				return Node{}, err
			}
			rv, err := p.resolveValue(f, v)
			if err != nil {
				return Node{}, err
			}
			clause.Values = append(clause.Values, rv)
			c := p.next()
			if c.kind == tkComma {
				continue
			}
			if c.kind != tkRParen {
				return Node{}, rqlErr(c.col, "expected , or )")
			}
			break
		}
		clause.Op = op
		return clause, nil
	case opTok.kind == tkOp:
		v, err := p.parseValue()
		if err != nil {
			return Node{}, err
		}
		return p.scalarClause(f, clause, opTok, v, listLike)
	}
	return Node{}, rqlErr(opTok.col, "expected an operator after "+ft.text+", found "+quoteTok(opTok))
}

func (p *rqlParser) scalarClause(f *field, clause Node, op, v rqlTok, listLike bool) (Node, error) {
	switch f.desc.Type {
	case "date":
		if v.kind == tkRelDate {
			switch op.text {
			case ">=", ">":
				clause.Op, clause.Values = "within_last", []string{v.text}
				return clause, nil
			}
			return Node{}, rqlErr(op.col, "relative dates work with >= (for example updated >= -30d)")
		}
		m := map[string]string{">=": "gte", ">": "gte", "<=": "lte", "<": "lte"}
		o, ok := m[op.text]
		if !ok {
			return Node{}, rqlErr(op.col, "use >=, <=, > or < with dates")
		}
		clause.Op, clause.Values = o, []string{v.text}
		return clause, nil
	case "number":
		m := map[string]string{"=": "eq", "!=": "ne", ">": "gt", ">=": "gte", "<": "lt", "<=": "lte"}
		o, ok := m[op.text]
		if !ok {
			return Node{}, rqlErr(op.col, "operator "+op.text+" does not work with numbers")
		}
		clause.Op, clause.Values = o, []string{v.text}
		return clause, nil
	case "boolean":
		if op.text != "=" {
			return Node{}, rqlErr(op.col, "use = with true or false")
		}
		clause.Op, clause.Values = "eq", []string{strings.ToLower(v.text)}
		return clause, nil
	}
	if listLike {
		rv, err := p.resolveValue(f, v)
		if err != nil {
			return Node{}, err
		}
		switch op.text {
		case "=":
			clause.Op = "in"
		case "!=":
			clause.Op = "not_in"
		default:
			return Node{}, rqlErr(op.col, "use =, != or IN with "+strings.ToLower(f.desc.Name))
		}
		clause.Values = []string{rv}
		return clause, nil
	}
	// text / url
	m := map[string]string{"=": "eq", "!=": "ne", "~": "contains"}
	o, ok := m[op.text]
	if !ok {
		return Node{}, rqlErr(op.col, "use =, != or ~ with text")
	}
	clause.Op, clause.Values = o, []string{v.text}
	return clause, nil
}

// ParseRQL parses a query for the owner into the shared AST and validates it against the registry.
func (s *Service) ParseRQL(ctx context.Context, ownerID uuid.UUID, role, query string) (RQLResult, error) {
	if err := requireRecruiter(role); err != nil {
		return RQLResult{}, err
	}
	if len([]rune(query)) > 2000 {
		return RQLResult{}, rqlErr(1, "query is too long")
	}
	reg, err := s.registry(ctx, ownerID)
	if err != nil {
		return RQLResult{}, err
	}
	toks, err := tokenize(query)
	if err != nil {
		return RQLResult{}, err
	}
	res, err := (&rqlParser{toks: toks, reg: reg}).parse()
	if err != nil {
		return RQLResult{}, err
	}
	if err := reg.Validate(res.Filter); err != nil {
		return RQLResult{}, err
	}
	return res, nil
}

// Suggestion is one autocomplete entry.
type Suggestion struct {
	Text   string `json:"text"`
	Kind   string `json:"kind" enums:"field,operator,value,keyword"`
	Detail string `json:"detail,omitempty"`
}

// SuggestRQL proposes completions at the cursor position (pos < 0 means end of text).
func (s *Service) SuggestRQL(ctx context.Context, ownerID uuid.UUID, role, q string, pos int) ([]Suggestion, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	runes := []rune(q)
	if pos < 0 || pos > len(runes) {
		pos = len(runes)
	}
	prefix := string(runes[:pos])
	// The word being typed is filtered out of the context and used to narrow the proposals.
	typing := ""
	trimmed := strings.TrimRightFunc(prefix, unicode.IsSpace)
	if len(trimmed) == len(prefix) {
		i := len(prefix)
		for i > 0 {
			r := rune(prefix[i-1])
			if unicode.IsSpace(r) || r == '(' || r == ',' {
				break
			}
			i--
		}
		typing = prefix[i:]
		prefix = prefix[:i]
	}
	toks, err := tokenize(prefix)
	if err != nil {
		return []Suggestion{}, nil
	}
	toks = toks[:len(toks)-1] // drop EOF
	reg, err := s.registry(ctx, ownerID)
	if err != nil {
		return nil, err
	}

	var out []Suggestion
	add := func(text, kind, detail string) {
		if typing == "" || strings.HasPrefix(strings.ToLower(text), strings.ToLower(typing)) {
			out = append(out, Suggestion{Text: text, Kind: kind, Detail: detail})
		}
	}
	fieldsHere := func() {
		for _, k := range reg.order {
			add(k, "field", reg.fields[k].desc.Name)
		}
		add("NOT", "keyword", "")
	}
	last := func(n int) *rqlTok {
		if len(toks) < n {
			return nil
		}
		return &toks[len(toks)-n]
	}
	isKW := func(t *rqlTok, kw string) bool { return t != nil && t.kind == tkIdent && strings.EqualFold(t.text, kw) }

	switch l := last(1); {
	case l == nil, l.kind == tkLParen, isKW(l, "AND"), isKW(l, "OR"), isKW(l, "NOT") && !isFieldTok(reg, last(2)):
		fieldsHere()
	case l.kind == tkIdent && reg.fields[strings.ToLower(l.text)] != nil || l.kind == tkIdent && strings.HasPrefix(l.text, "cf.") && reg.fields[l.text] != nil:
		f := reg.fields[strings.ToLower(l.text)]
		if f == nil {
			f = reg.fields[l.text]
		}
		for _, op := range rqlOperatorsFor(f) {
			add(op, "operator", "")
		}
	case l.kind == tkOp || isKW(l, "IN") || l.kind == tkComma || l.kind == tkLParen:
		if f := fieldBefore(reg, toks); f != nil {
			for _, v := range s.valueSuggestions(ctx, ownerID, f) {
				add(v.Text, "value", v.Detail)
			}
		}
	default:
		add("AND", "keyword", "")
		add("OR", "keyword", "")
		add("ORDER BY", "keyword", "")
	}
	if len(out) > 40 {
		out = out[:40]
	}
	if out == nil {
		out = []Suggestion{}
	}
	return out, nil
}

func isFieldTok(reg *Registry, t *rqlTok) bool {
	return t != nil && t.kind == tkIdent && reg.fields[strings.ToLower(t.text)] != nil
}

func fieldBefore(reg *Registry, toks []rqlTok) *field {
	for i := len(toks) - 1; i >= 0; i-- {
		t := toks[i]
		if t.kind == tkIdent {
			if f, ok := reg.fields[strings.ToLower(t.text)]; ok {
				return f
			}
			if f, ok := reg.fields[t.text]; ok {
				return f
			}
		}
	}
	return nil
}

func rqlOperatorsFor(f *field) []string {
	switch f.desc.Type {
	case "date":
		return []string{">=", "<=", ">", "<", "IS EMPTY"}
	case "number":
		return []string{"=", "!=", ">", ">=", "<", "<=", "IS EMPTY"}
	case "text", "url":
		return []string{"=", "!=", "~", "IS EMPTY"}
	case "boolean":
		return []string{"="}
	default:
		return []string{"=", "!=", "IN", "NOT IN", "IS EMPTY", "IS NOT EMPTY"}
	}
}

func (s *Service) valueSuggestions(ctx context.Context, ownerID uuid.UUID, f *field) []Suggestion {
	switch f.desc.Key {
	case "labels":
		labels, _ := s.store.listLabels(ctx, ownerID, false)
		out := make([]Suggestion, 0, len(labels))
		for _, l := range labels {
			out = append(out, Suggestion{Text: quoteIfNeeded(l.Slug), Detail: l.Name})
		}
		return out
	case "level":
		sets, _ := s.loadOptionSets(ctx, s.pool, ownerID)
		out := make([]Suggestion, 0, len(sets[KindSeniority]))
		for _, l := range sets[KindSeniority] {
			if !l.Hidden {
				out = append(out, Suggestion{Text: quoteIfNeeded(l.Name)})
			}
		}
		return out
	case "created", "updated":
		return []Suggestion{{Text: "-7d", Detail: "last 7 days"}, {Text: "-30d", Detail: "last 30 days"}, {Text: "-6m", Detail: "last 6 months"}}
	}
	out := make([]Suggestion, 0, len(f.desc.Options))
	for _, o := range f.desc.Options {
		out = append(out, Suggestion{Text: quoteIfNeeded(o.ID), Detail: o.Label})
	}
	return out
}

func quoteIfNeeded(s string) string {
	if strings.ContainsAny(s, " ,()\"'") {
		return "\"" + s + "\""
	}
	return s
}
