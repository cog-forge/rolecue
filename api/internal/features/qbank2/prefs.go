package qbank2

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Prefs is one account's Question Bank configuration beyond the value lists: what a new question starts with,
// which fields it must have, how the list opens and which filter fields show. It lives in
// user_configs.feature_flags -> bank_prefs, next to the pinned filter fields.
type Prefs struct {
	Defaults     PrefDefaults     `json:"defaults"`
	Required     []string         `json:"required"`
	View         PrefView         `json:"view"`
	FilterFields PrefFilterFields `json:"filter_fields"`
}

// PrefDefaults pre-fill the new-question form.
type PrefDefaults struct {
	Difficulty   *string  `json:"difficulty"`
	QuestionType *string  `json:"question_type"`
	LevelID      *string  `json:"level_id"`
	TopicID      *string  `json:"topic_id"`
	LabelIDs     []string `json:"label_ids"`
	AnswerTime   *int32   `json:"answer_time_seconds"`
}

// PrefView is how the question list opens.
type PrefView struct {
	PageSize  int      `json:"page_size"`
	SortField string   `json:"sort_field"`
	SortDir   string   `json:"sort_dir"`
	Columns   []string `json:"columns"`
}

// PrefFilterFields hides filter fields and orders the rest. Hidden fields still work in saved filters and RQL.
type PrefFilterFields struct {
	Hidden []string `json:"hidden"`
	Order  []string `json:"order"`
}

// requirable are the fields a recruiter can make mandatory when creating or editing a question by hand.
var requirable = []string{"difficulty", "question_type", "level", "topic", "labels"}

// prefColumns are the columns the question list can show.
var prefColumns = map[string]struct{}{
	"key": {}, "summary": {}, "status": {}, "labels": {}, "difficulty": {}, "level": {}, "type": {}, "topic": {},
	"used": {}, "created": {}, "updated": {}, "answer_time": {},
}

var customColumnRe = regexp.MustCompile(`^cf\.[a-z][a-z0-9_]{0,39}$`)

var pageSizes = map[int]struct{}{10: {}, 25: {}, 50: {}, 100: {}}

// DefaultPrefs is what an account that never opened the settings gets.
func DefaultPrefs() Prefs {
	return Prefs{
		Defaults:     PrefDefaults{LabelIDs: []string{}},
		Required:     []string{},
		View:         PrefView{PageSize: 25, SortField: "updated", SortDir: "desc", Columns: []string{"status", "difficulty", "updated"}},
		FilterFields: PrefFilterFields{Hidden: []string{}, Order: []string{}},
	}
}

// prefEnv is what a preference may point at. It is built from the account's current data.
type prefEnv struct {
	Sets   OptionSets
	Labels map[string]struct{} // label ids
	Topics map[string]struct{} // topic ids that exist for the account (only the ones asked about)
	Fields map[string]struct{} // filter field keys
	Custom map[string]struct{} // custom field keys ("cf.x")
}

func dedupe(in []string) []string {
	seen := make(map[string]struct{}, len(in))
	out := make([]string, 0, len(in))
	for _, v := range in {
		if _, dup := seen[v]; dup {
			continue
		}
		seen[v] = struct{}{}
		out = append(out, v)
	}
	return out
}

func has(m map[string]struct{}, k string) bool { _, ok := m[k]; return ok }

// normalizePrefs checks a preferences document. With strict=true an unknown reference is an error (a write); with
// strict=false it is dropped (a read, after the thing it pointed at was deleted).
func normalizePrefs(in Prefs, env prefEnv, strict bool) (Prefs, error) {
	out := DefaultPrefs()
	bad := func(msg string) error {
		if strict {
			return invalid(msg)
		}
		return nil
	}

	pickKey := func(v *string, kind, label string) (*string, error) {
		if v == nil || *v == "" {
			return nil, nil
		}
		for _, o := range env.Sets[kind] {
			if o.Key == *v && !o.Hidden {
				return v, nil
			}
		}
		return nil, bad("default " + label + " is not one of your values")
	}
	var err error
	if out.Defaults.Difficulty, err = pickKey(in.Defaults.Difficulty, KindDifficulty, "difficulty"); err != nil {
		return out, err
	}
	if out.Defaults.QuestionType, err = pickKey(in.Defaults.QuestionType, KindQuestionType, "question type"); err != nil {
		return out, err
	}
	if out.Defaults.LevelID, err = pickKey(in.Defaults.LevelID, KindSeniority, "seniority"); err != nil {
		return out, err
	}
	if in.Defaults.TopicID != nil && *in.Defaults.TopicID != "" {
		if has(env.Topics, *in.Defaults.TopicID) {
			out.Defaults.TopicID = in.Defaults.TopicID
		} else if e := bad("default topic does not exist"); e != nil {
			return out, e
		}
	}
	for _, id := range dedupe(in.Defaults.LabelIDs) {
		if has(env.Labels, id) {
			out.Defaults.LabelIDs = append(out.Defaults.LabelIDs, id)
		} else if e := bad("default label does not exist"); e != nil {
			return out, e
		}
	}
	if len(out.Defaults.LabelIDs) > 10 {
		return out, invalid("at most 10 default labels")
	}
	if in.Defaults.AnswerTime != nil {
		if *in.Defaults.AnswerTime < 30 || *in.Defaults.AnswerTime > 600 {
			if e := bad("default answer time must be between 30 and 600 seconds"); e != nil {
				return out, e
			}
		} else {
			out.Defaults.AnswerTime = in.Defaults.AnswerTime
		}
	}

	allowedReq := map[string]struct{}{}
	for _, r := range requirable {
		allowedReq[r] = struct{}{}
	}
	out.Required = []string{}
	for _, r := range dedupe(in.Required) {
		if !has(allowedReq, r) {
			if e := bad("cannot require " + r); e != nil {
				return out, e
			}
			continue
		}
		out.Required = append(out.Required, r)
	}
	sort.Strings(out.Required)

	if in.View.PageSize != 0 {
		if _, ok := pageSizes[in.View.PageSize]; !ok {
			return out, invalid("page size must be 10, 25, 50 or 100")
		}
		out.View.PageSize = in.View.PageSize
	}
	if in.View.SortField != "" {
		if _, ok := sortDefs[in.View.SortField]; !ok {
			return out, invalid("cannot sort by " + in.View.SortField)
		}
		out.View.SortField = in.View.SortField
	}
	switch in.View.SortDir {
	case "":
	case "asc", "desc":
		out.View.SortDir = in.View.SortDir
	default:
		return out, invalid("sort direction must be asc or desc")
	}
	if in.View.Columns != nil {
		cols := []string{}
		for _, c := range dedupe(in.View.Columns) {
			switch {
			case has(prefColumns, c):
				cols = append(cols, c)
			case customColumnRe.MatchString(c):
				if has(env.Custom, c) {
					cols = append(cols, c)
				} else if e := bad("unknown column " + c); e != nil {
					return out, e
				}
			default:
				return out, invalid("unknown column " + c)
			}
		}
		if len(cols) > 12 {
			return out, invalid("at most 12 columns")
		}
		out.View.Columns = cols
	}

	hidden := []string{}
	for _, k := range dedupe(in.FilterFields.Hidden) {
		if has(env.Fields, k) {
			hidden = append(hidden, k)
		} else if e := bad("unknown filter field " + k); e != nil {
			return out, e
		}
	}
	order := []string{}
	for _, k := range dedupe(in.FilterFields.Order) {
		if has(env.Fields, k) {
			order = append(order, k)
		} else if e := bad("unknown filter field " + k); e != nil {
			return out, e
		}
	}
	out.FilterFields = PrefFilterFields{Hidden: hidden, Order: order}
	return out, nil
}

// missingRequired lists the required fields a question does not have.
func missingRequired(required []string, present map[string]bool) []string {
	out := []string{}
	for _, r := range required {
		if !present[r] {
			out = append(out, r)
		}
	}
	return out
}

func requiredError(missing []string) error {
	return apperror.New(apperror.CodeQuestionBankFieldInvalid, "required fields are missing").
		WithDetails(map[string]any{"missing": missing})
}

// ---- storage ----

func (s *store) loadPrefs(ctx context.Context, q Q, owner uuid.UUID) (Prefs, error) {
	var raw []byte
	err := q.QueryRow(ctx, `SELECT feature_flags -> 'bank_prefs' FROM public.user_configs WHERE user_id = $1`, owner).Scan(&raw)
	p := DefaultPrefs()
	if errors.Is(err, pgx.ErrNoRows) || len(raw) == 0 || string(raw) == "null" {
		return p, nil
	}
	if err != nil {
		return p, err
	}
	var stored Prefs
	if json.Unmarshal(raw, &stored) != nil {
		return p, nil
	}
	return stored, nil
}

func (s *store) savePrefs(ctx context.Context, q Q, owner uuid.UUID, p Prefs) error {
	raw, _ := json.Marshal(p)
	_, err := q.Exec(ctx, `
		INSERT INTO public.user_configs (user_id, feature_flags) VALUES ($1, jsonb_build_object('bank_prefs', $2::jsonb))
		ON CONFLICT (user_id) DO UPDATE
		SET feature_flags = jsonb_set(COALESCE(public.user_configs.feature_flags, '{}'::jsonb), '{bank_prefs}', $2::jsonb)`,
		owner, raw)
	return err
}

func (s *Service) prefEnv(ctx context.Context, q Q, owner uuid.UUID, topicIDs ...string) (prefEnv, error) {
	sets, err := s.loadOptionSets(ctx, q, owner)
	if err != nil {
		return prefEnv{}, err
	}
	defs, err := s.store.listFieldDefs(ctx, owner, false)
	if err != nil {
		return prefEnv{}, err
	}
	labels, err := s.store.listLabels(ctx, owner, false)
	if err != nil {
		return prefEnv{}, err
	}
	reg := BuildRegistry(defs, labels, sets)
	env := prefEnv{Sets: sets, Labels: map[string]struct{}{}, Topics: map[string]struct{}{}, Fields: map[string]struct{}{}, Custom: map[string]struct{}{}}
	for _, l := range labels {
		env.Labels[l.ID.String()] = struct{}{}
	}
	for k := range reg.fields {
		env.Fields[k] = struct{}{}
	}
	for _, d := range defs {
		env.Custom["cf."+d.Key] = struct{}{}
	}
	for _, id := range topicIDs {
		if id == "" {
			continue
		}
		u, err := uuid.Parse(id)
		if err != nil {
			continue
		}
		var ok bool
		if err := q.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM public.question_topics WHERE id = $1 AND (owner_id IS NULL OR owner_id = $2))`, u, owner).Scan(&ok); err != nil {
			return prefEnv{}, err
		}
		if ok {
			env.Topics[id] = struct{}{}
		}
	}
	return env, nil
}

// Preferences returns the account's configuration with references to deleted things dropped.
func (s *Service) Preferences(ctx context.Context, owner uuid.UUID, role string) (Prefs, error) {
	if err := requireRecruiter(role); err != nil {
		return Prefs{}, err
	}
	load := func(loadCtx context.Context) (Prefs, error) {
		stored, err := s.store.loadPrefs(loadCtx, s.pool, owner)
		if err != nil {
			return Prefs{}, err
		}
		topic := ""
		if stored.Defaults.TopicID != nil {
			topic = *stored.Defaults.TopicID
		}
		env, err := s.prefEnv(loadCtx, s.pool, owner, topic)
		if err != nil {
			return Prefs{}, err
		}
		return normalizePrefs(stored, env, false)
	}
	if s.cache == nil {
		return load(ctx)
	}
	key := fmt.Sprintf("qb2:prefs:%s:o%d:g%d",
		owner.String(),
		s.cache.Epoch(cache.NSQBankOwner(owner)),
		s.cache.Epoch(cache.NSQBankGlobal()),
	)
	return cache.GetOrLoad(ctx, s.cache, key, 180*time.Second, load)
}

// SetPreferences replaces the configuration after checking every reference.
func (s *Service) SetPreferences(ctx context.Context, owner uuid.UUID, role string, in Prefs) (Prefs, error) {
	if err := requireRecruiter(role); err != nil {
		return Prefs{}, err
	}
	topic := ""
	if in.Defaults.TopicID != nil {
		topic = *in.Defaults.TopicID
	}
	env, err := s.prefEnv(ctx, s.pool, owner, topic)
	if err != nil {
		return Prefs{}, err
	}
	clean, err := normalizePrefs(in, env, true)
	if err != nil {
		return Prefs{}, err
	}
	if err := s.store.savePrefs(ctx, s.pool, owner, clean); err != nil {
		return Prefs{}, err
	}
	s.bumpOwner(owner, false)
	return clean, nil
}

// RequiredFields is the list of fields the account made mandatory.
func (s *Service) RequiredFields(ctx context.Context, owner uuid.UUID) ([]string, error) {
	p, err := s.store.loadPrefs(ctx, s.pool, owner)
	if err != nil {
		return nil, err
	}
	var out []string
	for _, r := range p.Required {
		for _, ok := range requirable {
			if r == ok {
				out = append(out, r)
			}
		}
	}
	return out, nil
}

// CheckRequiredOnCreate refuses a new question that lacks a field the account made mandatory.
func (s *Service) CheckRequiredOnCreate(ctx context.Context, owner uuid.UUID, present map[string]bool) error {
	required, err := s.RequiredFields(ctx, owner)
	if err != nil || len(required) == 0 {
		return err
	}
	if m := missingRequired(required, present); len(m) > 0 {
		return requiredError(m)
	}
	return nil
}

// checkRequiredOnPatch refuses an edit that empties a mandatory field.
func (s *Service) checkRequiredOnPatch(ctx context.Context, owner uuid.UUID, in PatchInput) error {
	if !in.SetDifficulty && !in.SetQuestionType && !in.SetLevel && !in.SetTopic && !in.SetLabels {
		return nil
	}
	required, err := s.RequiredFields(ctx, owner)
	if err != nil || len(required) == 0 {
		return err
	}
	cleared := map[string]bool{}
	if in.SetDifficulty && (in.Difficulty == nil || *in.Difficulty == "") {
		cleared["difficulty"] = true
	}
	if in.SetQuestionType && (in.QuestionType == nil || *in.QuestionType == "") {
		cleared["question_type"] = true
	}
	if in.SetLevel && in.LevelID == nil {
		cleared["level"] = true
	}
	if in.SetTopic && in.TopicID == nil {
		cleared["topic"] = true
	}
	if in.SetLabels && len(in.LabelIDs) == 0 {
		cleared["labels"] = true
	}
	var missing []string
	for _, r := range required {
		if cleared[r] {
			missing = append(missing, r)
		}
	}
	if len(missing) > 0 {
		return requiredError(missing)
	}
	return nil
}
