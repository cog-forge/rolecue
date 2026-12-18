// Package qbank2 implements Question Bank 2.0 extensions (RQL search, saved filters, labels,
// custom fields, configurable options, versioning, entitlements, and capacity purchases) on top of
// reusable_questions. Per-posting core_questions belong to features/questionbank, and core
// reusable_questions CRUD/LSH/import belong to features/reusablebank (delegated via Core).
package qbank2

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	rbdomain "github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Core is the part of the existing Question Bank service this package reuses for every change that needs
// its validation, capacity and duplicate rules (content, answer, scoring guide, taxonomy, restore).
type Core interface {
	Update(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID, patch rbdomain.UpdatePatch) (rbdomain.Question, error)
}

// Service is the Question Bank 2.0 application service.
type Service struct {
	pool  DB
	store *store
	core  Core
	Ents  *Entitlements
	cache cache.Store
}

// NewService wires the service.
func NewService(pool DB, core Core) *Service {
	return &Service{pool: pool, store: &store{db: pool}, core: core, Ents: NewEntitlements(pool)}
}

// SetCache installs the optional cache store; nil disables caching.
func (s *Service) SetCache(c cache.Store) { s.cache = c }

func (s *Service) bumpOwner(ownerID uuid.UUID, includeRubrics bool) {
	if s.cache == nil {
		return
	}
	if includeRubrics {
		s.cache.Bump(cache.NSQBankOwner(ownerID), cache.NSRubricsOwner(ownerID))
		return
	}
	s.cache.Bump(cache.NSQBankOwner(ownerID))
}

func (s *Service) bumpRoleScoped(role string, userID uuid.UUID) {
	if s.cache == nil {
		return
	}
	if role == "admin" {
		s.cache.Bump(cache.NSQBankGlobal())
		return
	}
	s.cache.Bump(cache.NSQBankOwner(userID))
}

func requireRecruiter(role string) error {
	if role != "recruiter" {
		return apperror.New(apperror.CodeForbidden, "recruiter access required")
	}
	return nil
}

func requireAdmin(role string) error {
	if role != "admin" {
		return apperror.New(apperror.CodeForbidden, "administrator access required")
	}
	return nil
}

func invalid(msg string) error { return apperror.New(apperror.CodeValidation, msg) }

// refuse is a VALIDATION_ERROR that names the request field, so the form shows it under that field.
func refuse(msg string, issue apperror.FieldIssue) error { return apperror.Invalid(msg, issue) }

func notFound() error {
	return apperror.New(apperror.CodeReusableQuestionNotFound, "question not found")
}

func (s *Service) registry(ctx context.Context, ownerID uuid.UUID) (*Registry, error) {
	load := func(loadCtx context.Context) (*Registry, error) {
		defs, err := s.store.listFieldDefs(loadCtx, ownerID, false)
		if err != nil {
			return nil, err
		}
		labels, err := s.store.listLabels(loadCtx, ownerID, false)
		if err != nil {
			return nil, err
		}
		sets, err := s.loadOptionSets(loadCtx, s.pool, ownerID)
		if err != nil {
			return nil, err
		}
		return BuildRegistry(defs, labels, sets), nil
	}
	if s.cache == nil {
		return load(ctx)
	}
	key := fmt.Sprintf("qb2:reg:%s:o%d:g%d",
		ownerID.String(),
		s.cache.Epoch(cache.NSQBankOwner(ownerID)),
		s.cache.Epoch(cache.NSQBankGlobal()),
	)
	return cache.GetOrLoad(ctx, s.cache, key, 120*time.Second, load)
}

// ---- reads ----

// Get returns one work item by UUID or key.
func (s *Service) Get(ctx context.Context, ownerID uuid.UUID, role, ref string) (WorkItem, error) {
	if err := requireRecruiter(role); err != nil {
		return WorkItem{}, err
	}
	if s.cache == nil {
		return s.store.getByRef(ctx, s.pool, ownerID, ref)
	}
	normRef := strings.ToLower(strings.TrimSpace(ref))
	key := fmt.Sprintf("qb2:item:%s:o%d:g%d:rg%d:ro%d:%s",
		ownerID.String(),
		s.cache.Epoch(cache.NSQBankOwner(ownerID)),
		s.cache.Epoch(cache.NSQBankGlobal()),
		s.cache.Epoch(cache.NSRubricsGlobal()),
		s.cache.Epoch(cache.NSRubricsOwner(ownerID)),
		normRef,
	)
	return cache.GetOrLoad(ctx, s.cache, key, 60*time.Second, func(loadCtx context.Context) (WorkItem, error) {
		return s.store.getByRef(loadCtx, s.pool, ownerID, ref)
	})
}

// Fields returns the filter field registry with the user's pinned fields.
func (s *Service) Fields(ctx context.Context, ownerID uuid.UUID, role string) ([]FieldDescriptor, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	load := func(loadCtx context.Context) ([]FieldDescriptor, error) {
		reg, err := s.registry(loadCtx, ownerID)
		if err != nil {
			return nil, err
		}
		pinned, err := s.store.pinnedFields(loadCtx, ownerID)
		if err != nil {
			return nil, err
		}
		prefs, err := s.store.loadPrefs(loadCtx, s.pool, ownerID)
		if err != nil {
			return nil, err
		}
		return orderFields(reg.Descriptors(pinned), prefs.FilterFields.Order, prefs.FilterFields.Hidden), nil
	}
	if s.cache == nil {
		return load(ctx)
	}
	key := fmt.Sprintf("qb2:fields:%s:o%d:g%d",
		ownerID.String(),
		s.cache.Epoch(cache.NSQBankOwner(ownerID)),
		s.cache.Epoch(cache.NSQBankGlobal()),
	)
	items, err := cache.GetOrLoad(ctx, s.cache, key, 180*time.Second, load)
	if err != nil || items == nil {
		return items, err
	}
	out := make([]FieldDescriptor, len(items))
	copy(out, items)
	return out, nil
}

// orderFields applies the account's filter-field order and hidden set. Fields missing from the saved order keep
// their registry order after the ordered ones, so a field added later (a new custom field) still shows up.
func orderFields(in []FieldDescriptor, order, hidden []string) []FieldDescriptor {
	hide := make(map[string]struct{}, len(hidden))
	for _, k := range hidden {
		hide[k] = struct{}{}
	}
	pos := make(map[string]int, len(order))
	for i, k := range order {
		if _, dup := pos[k]; !dup {
			pos[k] = i
		}
	}
	out := make([]FieldDescriptor, len(in))
	copy(out, in)
	for i := range out {
		_, out[i].Hidden = hide[out[i].Key]
	}
	sort.SliceStable(out, func(i, j int) bool {
		pi, oki := pos[out[i].Key]
		pj, okj := pos[out[j].Key]
		switch {
		case oki && okj:
			return pi < pj
		case oki:
			return true
		default:
			return false
		}
	})
	return out
}

// SetPinnedFields stores which fields the user keeps on the filter bar.
func (s *Service) SetPinnedFields(ctx context.Context, ownerID uuid.UUID, role string, keys []string) error {
	if err := requireRecruiter(role); err != nil {
		return err
	}
	reg, err := s.registry(ctx, ownerID)
	if err != nil {
		return err
	}
	if len(keys) > 12 {
		return invalid("at most 12 pinned fields")
	}
	for _, k := range keys {
		if _, ok := reg.fields[k]; !ok {
			return filterErr("unknown field " + k)
		}
	}
	if err := s.store.setPinnedFields(ctx, ownerID, keys); err != nil {
		return err
	}
	s.bumpOwner(ownerID, false)
	return nil
}

// FacetResult is the response of the options endpoint.
type FacetResult struct {
	Options []FacetOption `json:"options"`
}

// FacetOption is one value with its count.
type FacetOption struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Color string `json:"color,omitempty"`
	Count int64  `json:"count"`
	Depth int    `json:"depth,omitempty"`
}

// Options returns facet counts for one field.
func (s *Service) Options(ctx context.Context, ownerID uuid.UUID, role, key, search string, filter Node) (FacetResult, error) {
	if err := requireRecruiter(role); err != nil {
		return FacetResult{}, err
	}
	load := func(loadCtx context.Context) (FacetResult, error) {
		opts, counts, err := s.FieldOptions(loadCtx, ownerID, key, search, filter)
		if err != nil {
			return FacetResult{}, err
		}
		out := FacetResult{Options: make([]FacetOption, 0, len(opts))}
		var colors map[string]string
		if key == "labels" {
			labels, _ := s.store.listLabels(loadCtx, ownerID, false)
			colors = map[string]string{}
			for _, l := range labels {
				colors[l.ID.String()] = l.Color
			}
		}
		for i, o := range opts {
			c := o.Color
			if colors != nil {
				c = colors[o.ID]
			}
			out.Options = append(out.Options, FacetOption{ID: o.ID, Label: o.Label, Color: c, Count: counts[i], Depth: o.Depth})
		}
		return out, nil
	}
	if s.cache == nil {
		return load(ctx)
	}
	cacheKey := fmt.Sprintf("qb2:opts:%s:o%d:g%d:rg%d:ro%d:%s:%s:%s",
		ownerID.String(),
		s.cache.Epoch(cache.NSQBankOwner(ownerID)),
		s.cache.Epoch(cache.NSQBankGlobal()),
		s.cache.Epoch(cache.NSRubricsGlobal()),
		s.cache.Epoch(cache.NSRubricsOwner(ownerID)),
		key,
		cache.HashKey(filter),
		search,
	)
	res, err := cache.GetOrLoad(ctx, s.cache, cacheKey, 60*time.Second, load)
	if err != nil {
		return FacetResult{}, err
	}
	copied := make([]FacetOption, len(res.Options))
	copy(copied, res.Options)
	return FacetResult{Options: copied}, nil
}

// SearchItems is Search with the recruiter role check.
func (s *Service) SearchItems(ctx context.Context, ownerID uuid.UUID, role string, req SearchRequest) (SearchResult, error) {
	if err := requireRecruiter(role); err != nil {
		return SearchResult{}, err
	}
	return s.Search(ctx, ownerID, req)
}

// Events returns the activity history.
func (s *Service) Events(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID) ([]Event, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	return s.store.events(ctx, ownerID, id, 200)
}

// Versions returns content versions, newest first.
func (s *Service) Versions(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID) ([]Version, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	return s.store.versions(ctx, ownerID, id)
}

// Links returns links in both directions.
func (s *Service) Links(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID) ([]Link, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	return s.store.links(ctx, ownerID, id)
}

// ---- patch ----

var probeSafe = regexp.MustCompile(`^[^\x00]+$`)

// cleanShort checks one short text; at names the field (and list item) an error refers to.
func cleanShort(raw string, max int, at apperror.FieldIssue) (string, error) {
	v := strings.TrimSpace(textsafe.Clean(raw))
	if v == "" || utf8.RuneCountInString(v) > max || !probeSafe.MatchString(v) {
		at.Reason, at.Params = apperror.ReasonTooLong, map[string]int{"max": max}
		if v == "" {
			at.Reason, at.Params = apperror.ReasonRequired, nil
		}
		return "", refuse("text must be 1 to "+strconv.Itoa(max)+" characters", at)
	}
	if textsafe.LooksLikeInjection(v) {
		at.Reason = apperror.ReasonUnsafe
		return "", refuse("text contains unsafe instructions", at)
	}
	return v, nil
}

func cleanList(field string, in []string, max, maxLen int) ([]string, error) {
	if len(in) > max {
		return nil, refuse("at most "+strconv.Itoa(max)+" items",
			apperror.FieldIssue{Field: field, Reason: apperror.ReasonTooMany, Params: map[string]int{"max": max}})
	}
	out := make([]string, 0, len(in))
	for index, v := range in {
		c, err := cleanShort(v, maxLen, apperror.FieldIssue{Field: field}.At(index))
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, nil
}

// Patch applies a work-item edit: core fields through the existing service, the extras here.
func (s *Service) Patch(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID, in PatchInput) (WorkItem, error) {
	if err := requireRecruiter(role); err != nil {
		return WorkItem{}, err
	}
	if in.ExpectedUpdatedAt.IsZero() {
		return WorkItem{}, invalid("expected_updated_at is required")
	}

	extras := in.SetLabels || in.SetAnswerTime || in.SetProbes || in.SetRedFlags || in.SetNotes || in.SetClarification || in.SetStatus || len(in.CustomFields) > 0
	core := in.Content != nil || in.SetExpectedAnswer || in.SetRubric || in.SetTopic || in.SetLevel ||
		in.SetDifficulty || in.SetQuestionType || in.IsActive != nil
	if !extras && !core {
		return WorkItem{}, invalid("at least one field must be provided")
	}

	archiving := in.IsActive != nil && !*in.IsActive
	if archiving {
		if extras || in.Content != nil || in.SetExpectedAnswer || in.SetRubric || in.SetTopic || in.SetLevel || in.SetDifficulty || in.SetQuestionType {
			return WorkItem{}, invalid("archive a question on its own")
		}
		return s.archiveOne(ctx, ownerID, id, in.ExpectedUpdatedAt, in.ArchiveReason, in.ArchiveNote)
	}

	if err := s.checkRequiredOnPatch(ctx, ownerID, in); err != nil {
		return WorkItem{}, err
	}

	// Validate every extra before the first write so a bad value cannot leave a half-applied edit.
	var prepared *preparedExtras
	if extras {
		p, err := s.prepareExtras(ctx, ownerID, in)
		if err != nil {
			return WorkItem{}, err
		}
		prepared = p
	}

	expected := in.ExpectedUpdatedAt
	if core {
		patch := rbdomain.UpdatePatch{
			ExpectedUpdatedAt: expected, Content: in.Content,
			SetExpectedAnswer: in.SetExpectedAnswer, ExpectedAnswer: in.ExpectedAnswer,
			SetRubric: in.SetRubric, RubricID: in.RubricID,
			SetTopic: in.SetTopic, TopicID: in.TopicID,
			SetLevel: in.SetLevel, LevelID: in.LevelID,
			SetDifficulty: in.SetDifficulty, Difficulty: in.Difficulty,
			SetQuestionType: in.SetQuestionType, QuestionType: in.QuestionType,
			IsActive: in.IsActive,
		}
		updated, err := s.core.Update(ctx, ownerID, role, id, patch)
		if err != nil {
			return WorkItem{}, mapRestoreConflict(err)
		}
		expected = updated.UpdatedAt
	}
	if extras {
		if err := s.applyExtras(ctx, ownerID, id, expected, prepared); err != nil {
			return WorkItem{}, err
		}
	}
	s.bumpOwner(ownerID, true)
	return s.store.getByRef(ctx, s.pool, ownerID, id.String())
}

// mapRestoreConflict turns the duplicate error of a restore into the v2 conflict error (same details).
func mapRestoreConflict(err error) error {
	var ae *apperror.AppError
	if errors.As(err, &ae) && ae.Code == apperror.CodeQuestionBankDuplicateActive {
		return apperror.New(apperror.CodeQuestionBankRestoreConflict, "an identical active question already exists").WithDetails(ae.Details)
	}
	return err
}

type preparedExtras struct {
	in     PatchInput
	probes []string
	flags  []string
	notes  *string
	// clarification is the cleaned approved explanation; nil clears it.
	clarification *string
	custom        map[string]any
	labels        []uuid.UUID
	slugs         []string
}

func (s *Service) prepareExtras(ctx context.Context, ownerID uuid.UUID, in PatchInput) (*preparedExtras, error) {
	p := &preparedExtras{in: in}
	var err error
	if in.SetProbes {
		if p.probes, err = cleanList("follow_up_probes", in.Probes, 5, 200); err != nil {
			return nil, err
		}
	}
	if in.SetRedFlags {
		if p.flags, err = cleanList("red_flags", in.RedFlags, 5, 200); err != nil {
			return nil, err
		}
	}
	if in.SetNotes && in.Notes != nil {
		n := strings.TrimSpace(textsafe.Clean(*in.Notes))
		if utf8.RuneCountInString(n) > 2000 {
			return nil, refuse("private notes are limited to 2000 characters", apperror.TooLong("private_notes", 2000))
		}
		p.notes = &n
	}
	if in.SetClarification && in.Clarification != nil {
		c := strings.TrimSpace(textsafe.Clean(*in.Clarification))
		if utf8.RuneCountInString(c) > maxClarificationRunes {
			return nil, refuse("the clarification is limited to 600 characters", apperror.TooLong("clarification", maxClarificationRunes))
		}
		if c != "" {
			p.clarification = &c
		}
	}
	if in.SetStatus && in.StatusKey != nil {
		if err := s.statusKeyValid(ctx, ownerID, *in.StatusKey); err != nil {
			return nil, err
		}
	}
	if in.SetAnswerTime && in.AnswerTime != nil && (*in.AnswerTime < 30 || *in.AnswerTime > 600) {
		return nil, refuse("answer time must be between 30 and 600 seconds", apperror.OutOfRange("answer_time_seconds", 30, 600))
	}
	if len(in.CustomFields) > 0 {
		defs, err := s.store.listFieldDefs(ctx, ownerID, false)
		if err != nil {
			return nil, err
		}
		if p.custom, err = validateCustom(defs, in.CustomFields); err != nil {
			return nil, err
		}
	}
	if in.SetLabels {
		limit, _, err := s.Ents.Int(ctx, ownerID, KeyMaxLabelsPerQ)
		if err != nil {
			return nil, err
		}
		if int64(len(in.LabelIDs)) > limit {
			return nil, apperror.New(apperror.CodeEntitlementLimitReached, "too many labels on one question").
				WithDetails(map[string]any{"key": KeyMaxLabelsPerQ, "limit": limit, "usage": len(in.LabelIDs)})
		}
		p.labels = in.LabelIDs
		labels, err := s.store.listLabels(ctx, ownerID, false)
		if err != nil {
			return nil, err
		}
		byID := map[uuid.UUID]Label{}
		for _, l := range labels {
			byID[l.ID] = l
		}
		for _, id := range in.LabelIDs {
			l, ok := byID[id]
			if !ok {
				return nil, refuse("unknown label", apperror.Field("label_ids", apperror.ReasonNotFound))
			}
			p.slugs = append(p.slugs, l.Slug)
		}
		if len(p.slugs) > questiontext.MaxTags {
			return nil, refuse("a question can carry at most 10 labels",
				apperror.FieldIssue{Field: "label_ids", Reason: apperror.ReasonTooMany, Params: map[string]int{"max": 10}})
		}
	}
	return p, nil
}

func (s *Service) applyExtras(ctx context.Context, ownerID, id uuid.UUID, expected time.Time, p *preparedExtras) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var updatedAt time.Time
		err := tx.QueryRow(ctx, `SELECT updated_at FROM public.reusable_questions WHERE id=$1 AND owner_id=$2 FOR UPDATE`, id, ownerID).Scan(&updatedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return notFound()
		}
		if err != nil {
			return err
		}
		if !updatedAt.Equal(expected) {
			return apperror.New(apperror.CodeQuestionBankStale, "question was modified by another request; reload and retry")
		}
		var active bool
		if err := tx.QueryRow(ctx, `SELECT is_active FROM public.reusable_questions WHERE id=$1`, id).Scan(&active); err != nil {
			return err
		}
		if !active {
			return apperror.New(apperror.CodeQuestionBankArchived, "restore this archived question before editing it")
		}
		sets := []string{"updated_at = now()"}
		args := []any{id}
		add := func(col string, v any) {
			args = append(args, v)
			sets = append(sets, col+" = $"+strconv.Itoa(len(args)))
		}
		if p.in.SetAnswerTime {
			add("answer_time_seconds", p.in.AnswerTime)
		}
		if p.in.SetStatus {
			add("status_key", p.in.StatusKey)
		}
		if p.in.SetProbes {
			add("follow_up_probes", nonNil(p.probes))
		}
		if p.in.SetRedFlags {
			add("red_flags", nonNil(p.flags))
		}
		if p.in.SetNotes {
			add("private_notes", p.notes)
		}
		if p.in.SetClarification {
			add("clarification", p.clarification)
		}
		if p.in.SetLabels {
			add("tags", nonNil(p.slugs)) // the label trigger rebuilds the join rows from the slugs
		}
		if len(p.custom) > 0 {
			args = append(args, mustJSON(p.custom))
			sets = append(sets, "custom_fields = jsonb_strip_nulls(custom_fields || $"+strconv.Itoa(len(args))+"::jsonb)")
		}
		_, err = tx.Exec(ctx, "UPDATE public.reusable_questions SET "+strings.Join(sets, ", ")+" WHERE id = $1", args...)
		return err
	})
}

func nonNil(in []string) []string {
	if in == nil {
		return []string{}
	}
	return in
}

// archiveOne archives with a reason in a single statement (the history trigger records the reason).
func (s *Service) archiveOne(ctx context.Context, ownerID, id uuid.UUID, expected time.Time, reason, note *string) (WorkItem, error) {
	if reason != nil {
		allowed, err := s.Allowed(ctx, ownerID, KindArchiveReason)
		if err != nil {
			return WorkItem{}, err
		}
		if !allowed(*reason) {
			return WorkItem{}, refuse("unknown archive reason", apperror.Field("archive_reason", apperror.ReasonInvalid))
		}
	}
	var cleanNote *string
	if note != nil {
		n := strings.TrimSpace(textsafe.Clean(*note))
		if utf8.RuneCountInString(n) > 500 {
			return WorkItem{}, refuse("archive note is limited to 500 characters", apperror.TooLong("archive_note", 500))
		}
		cleanNote = &n
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var updatedAt time.Time
		var active bool
		err := tx.QueryRow(ctx, `SELECT updated_at, is_active FROM public.reusable_questions WHERE id=$1 AND owner_id=$2 FOR UPDATE`, id, ownerID).Scan(&updatedAt, &active)
		if errors.Is(err, pgx.ErrNoRows) {
			return notFound()
		}
		if err != nil {
			return err
		}
		if !updatedAt.Equal(expected) {
			return apperror.New(apperror.CodeQuestionBankStale, "question was modified by another request; reload and retry")
		}
		if !active {
			return nil // idempotent
		}
		_, err = tx.Exec(ctx, `UPDATE public.reusable_questions
			SET is_active=false, archive_reason=$3, archive_note=$4, archived_by=$2, updated_at=now() WHERE id=$1`, id, ownerID, reason, cleanNote)
		return err
	})
	if err != nil {
		return WorkItem{}, err
	}
	s.bumpOwner(ownerID, true)
	return s.store.getByRef(ctx, s.pool, ownerID, id.String())
}

// ---- bulk actions ----

// BulkItem identifies one question in a bulk action with an optional stale guard.
type BulkItem struct {
	ID        uuid.UUID  `json:"id" format:"uuid"`
	UpdatedAt *time.Time `json:"updated_at,omitempty"`
}

func (s *Service) bulkLimit(ctx context.Context, ownerID uuid.UUID, n int) error {
	if n == 0 {
		return invalid("items must not be empty")
	}
	limit, _, err := s.Ents.Int(ctx, ownerID, KeyMaxBulkItems)
	if err != nil {
		return err
	}
	if limit > 100 {
		limit = 100
	}
	if int64(n) > limit {
		return invalid("too many items in one bulk action")
	}
	return nil
}

// BulkArchive archives up to the plan limit of questions, reporting a per-item outcome.
func (s *Service) BulkArchive(ctx context.Context, ownerID uuid.UUID, role string, items []BulkItem, reason, note *string) (BulkResult, error) {
	if err := requireRecruiter(role); err != nil {
		return BulkResult{}, err
	}
	if err := s.bulkLimit(ctx, ownerID, len(items)); err != nil {
		return BulkResult{}, err
	}
	res := BulkResult{Items: make([]BulkOutcome, 0, len(items))}
	for _, it := range items {
		out := BulkOutcome{ID: it.ID}
		cur, err := s.store.getByRef(ctx, s.pool, ownerID, it.ID.String())
		if err != nil {
			out.Outcome, out.Message = "failed_not_found", "question not found"
			res.Items = append(res.Items, out)
			continue
		}
		out.Key = cur.Key
		expected := cur.UpdatedAt
		if it.UpdatedAt != nil {
			expected = *it.UpdatedAt
		}
		w, err := s.archiveOne(ctx, ownerID, it.ID, expected, reason, note)
		switch {
		case err == nil:
			out.Outcome, out.UpdatedAt = "archived", &w.UpdatedAt
		case apperror.IsCode(err, apperror.CodeQuestionBankStale):
			out.Outcome = "failed_stale"
		default:
			out.Outcome, out.Message = "failed", err.Error()
		}
		res.Items = append(res.Items, out)
	}
	return res, nil
}

// BulkRestore restores archived questions through the core rules (capacity, duplicate guard).
func (s *Service) BulkRestore(ctx context.Context, ownerID uuid.UUID, role string, items []BulkItem) (BulkResult, error) {
	if err := requireRecruiter(role); err != nil {
		return BulkResult{}, err
	}
	if err := s.bulkLimit(ctx, ownerID, len(items)); err != nil {
		return BulkResult{}, err
	}
	active := true
	res := BulkResult{Items: make([]BulkOutcome, 0, len(items))}
	for _, it := range items {
		out := BulkOutcome{ID: it.ID}
		cur, err := s.store.getByRef(ctx, s.pool, ownerID, it.ID.String())
		if err != nil {
			out.Outcome, out.Message = "failed_not_found", "question not found"
			res.Items = append(res.Items, out)
			continue
		}
		out.Key = cur.Key
		expected := cur.UpdatedAt
		if it.UpdatedAt != nil {
			expected = *it.UpdatedAt
		}
		q, err := s.core.Update(ctx, ownerID, role, it.ID, rbdomain.UpdatePatch{ExpectedUpdatedAt: expected, IsActive: &active})
		var ae *apperror.AppError
		switch {
		case err == nil:
			t := q.UpdatedAt
			out.Outcome, out.UpdatedAt = "restored", &t
		case errors.As(err, &ae) && ae.Code == apperror.CodeQuestionBankStale:
			out.Outcome = "failed_stale"
		case errors.As(err, &ae) && ae.Code == apperror.CodeQuestionBankCapacityReached:
			out.Outcome, out.Message = "failed_capacity", "question limit reached"
		case errors.As(err, &ae) && ae.Code == apperror.CodeQuestionBankDuplicateActive:
			out.Outcome = "failed_duplicate_active"
			if d, ok := ae.Details.(rbdomain.DuplicateConflictDetails); ok {
				out.Existing = &LinkedQ{ID: d.Existing.ID, Content: d.Existing.Content}
			}
		default:
			out.Outcome, out.Message = "failed", err.Error()
		}
		res.Items = append(res.Items, out)
	}
	s.bumpOwner(ownerID, true)
	return res, nil
}

// BulkEditInput changes the same fields on many questions.
type BulkEditInput struct {
	Items           []BulkItem
	AddLabels       []uuid.UUID
	RemoveLabels    []uuid.UUID
	SetDifficulty   bool
	Difficulty      *string
	SetLevel        bool
	LevelID         *uuid.UUID
	SetQuestionType bool
	QuestionType    *string
	SetStatus       bool
	StatusKey       *string
}

// BulkEdit applies label add/remove and simple field sets to many questions.
func (s *Service) BulkEdit(ctx context.Context, ownerID uuid.UUID, role string, in BulkEditInput) (BulkResult, error) {
	if err := requireRecruiter(role); err != nil {
		return BulkResult{}, err
	}
	if err := s.bulkLimit(ctx, ownerID, len(in.Items)); err != nil {
		return BulkResult{}, err
	}
	res := BulkResult{Items: make([]BulkOutcome, 0, len(in.Items))}
	for _, it := range in.Items {
		out := BulkOutcome{ID: it.ID}
		cur, err := s.store.getByRef(ctx, s.pool, ownerID, it.ID.String())
		if err != nil {
			out.Outcome, out.Message = "failed_not_found", "question not found"
			res.Items = append(res.Items, out)
			continue
		}
		out.Key = cur.Key
		patch := PatchInput{ExpectedUpdatedAt: cur.UpdatedAt, SetDifficulty: in.SetDifficulty, Difficulty: in.Difficulty, SetLevel: in.SetLevel, LevelID: in.LevelID,
			SetQuestionType: in.SetQuestionType, QuestionType: in.QuestionType, SetStatus: in.SetStatus, StatusKey: in.StatusKey}
		if it.UpdatedAt != nil {
			patch.ExpectedUpdatedAt = *it.UpdatedAt
		}
		if len(in.AddLabels)+len(in.RemoveLabels) > 0 {
			set := map[uuid.UUID]struct{}{}
			for _, l := range cur.Labels {
				set[l.ID] = struct{}{}
			}
			for _, id := range in.AddLabels {
				set[id] = struct{}{}
			}
			for _, id := range in.RemoveLabels {
				delete(set, id)
			}
			patch.SetLabels = true
			for id := range set {
				patch.LabelIDs = append(patch.LabelIDs, id)
			}
		}
		w, err := s.Patch(ctx, ownerID, role, it.ID, patch)
		switch {
		case err == nil:
			out.Outcome, out.UpdatedAt = "updated", &w.UpdatedAt
		case apperror.IsCode(err, apperror.CodeQuestionBankStale):
			out.Outcome = "failed_stale"
		case apperror.IsCode(err, apperror.CodeQuestionBankArchived):
			out.Outcome, out.Message = "failed_archived", "restore the question before editing it"
		default:
			out.Outcome, out.Message = "failed", err.Error()
		}
		res.Items = append(res.Items, out)
	}
	return res, nil
}

// RestoreAsVariant restores an archived question under new text when an identical active one exists
// (spec §8): the text must differ, and the restored question links to the active one as variant_of.
func (s *Service) RestoreAsVariant(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID, content string) (WorkItem, error) {
	if err := requireRecruiter(role); err != nil {
		return WorkItem{}, err
	}
	content = strings.TrimSpace(textsafe.Clean(content))
	if content == "" || utf8.RuneCountInString(content) > rbdomain.MaxQuestionRunes {
		issue := apperror.TooLong("content", rbdomain.MaxQuestionRunes)
		if content == "" {
			issue = apperror.Field("content", apperror.ReasonRequired)
		}
		return WorkItem{}, apperror.New(apperror.CodeQuestionContentLength, "content must be 1 to 1000 characters").WithFields(issue)
	}
	if textsafe.LooksLikeInjection(content) {
		return WorkItem{}, refuse("content contains unsafe instructions", apperror.Field("content", apperror.ReasonUnsafe))
	}
	hash := questiontext.NormalizedHash(content)
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := lockOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		var active bool
		var oldHash string
		err := tx.QueryRow(ctx, `SELECT is_active, normalized_hash FROM public.reusable_questions WHERE id=$1 AND owner_id=$2 FOR UPDATE`, id, ownerID).Scan(&active, &oldHash)
		if errors.Is(err, pgx.ErrNoRows) {
			return notFound()
		}
		if err != nil {
			return err
		}
		if active {
			return apperror.New(apperror.CodeQuestionBankNotArchived, "question is not archived")
		}
		if hash == oldHash {
			return refuse("change the text so it differs from the active question", apperror.Field("content", apperror.ReasonDuplicate))
		}
		var activeCount int64
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM public.reusable_questions WHERE owner_id=$1 AND is_active`, ownerID).Scan(&activeCount); err != nil {
			return err
		}
		var limit int32
		if err := tx.QueryRow(ctx, `SELECT public.resolve_entitlement_int($1,'qbank.max_active_questions',100)`, ownerID).Scan(&limit); err != nil {
			return err
		}
		if activeCount >= int64(limit) {
			return apperror.New(apperror.CodeQuestionBankCapacityReached, "question bank capacity limit reached")
		}
		var existingID uuid.UUID
		err = tx.QueryRow(ctx, `SELECT id FROM public.reusable_questions WHERE owner_id=$1 AND is_active AND normalized_hash=$2`, ownerID, hash).Scan(&existingID)
		if err == nil {
			return apperror.New(apperror.CodeQuestionBankDuplicateActive, "an identical active question already exists")
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE public.reusable_questions
			SET content=$2, normalized_hash=$3, search_tokens=$4, is_active=true, updated_at=now() WHERE id=$1`,
			id, content, hash, questiontext.SortedTokens(content)); err != nil {
			return err
		}
		// The variant relates to the active question that blocked the plain restore, when it is known.
		var original uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT id FROM public.reusable_questions WHERE owner_id=$1 AND is_active AND normalized_hash=$2 AND id<>$3`, ownerID, oldHash, id).Scan(&original); err == nil {
			_, err = tx.Exec(ctx, `INSERT INTO public.reusable_question_links (owner_id, from_id, to_id, type) VALUES ($1,$2,$3,'variant_of') ON CONFLICT DO NOTHING`, ownerID, id, original)
			return err
		}
		return nil
	})
	if err != nil {
		return WorkItem{}, err
	}
	s.bumpOwner(ownerID, true)
	return s.store.getByRef(ctx, s.pool, ownerID, id.String())
}

// Revert restores the gradable content of an earlier version as a new edit (history is never rewritten).
func (s *Service) Revert(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID, version int, expected time.Time) (WorkItem, error) {
	if err := requireRecruiter(role); err != nil {
		return WorkItem{}, err
	}
	var content string
	var answer *string
	var rubric *uuid.UUID
	err := s.pool.QueryRow(ctx, `SELECT v.content, v.expected_answer, v.rubric_id FROM public.reusable_question_versions v
		JOIN public.reusable_questions rq ON rq.id=v.question_id WHERE v.question_id=$1 AND v.version=$2 AND rq.owner_id=$3`, id, version, ownerID).Scan(&content, &answer, &rubric)
	if errors.Is(err, pgx.ErrNoRows) {
		return WorkItem{}, notFound()
	}
	if err != nil {
		return WorkItem{}, err
	}
	in := PatchInput{ExpectedUpdatedAt: expected, Content: &content, SetExpectedAnswer: true, ExpectedAnswer: answer, SetRubric: true, RubricID: rubric}
	return s.Patch(ctx, ownerID, role, id, in)
}

// ---- links ----

// AddLink creates a link between two of the owner's questions.
func (s *Service) AddLink(ctx context.Context, ownerID uuid.UUID, role string, from uuid.UUID, toRef, typ string) error {
	if err := requireRecruiter(role); err != nil {
		return err
	}
	switch typ {
	case "variant_of", "follow_up_of", "duplicates", "replaces":
	default:
		return invalid("unknown link type")
	}
	to, err := s.store.getByRef(ctx, s.pool, ownerID, toRef)
	if err != nil {
		return err
	}
	if to.ID == from {
		return invalid("a question cannot link to itself")
	}
	if _, err := s.store.getByRef(ctx, s.pool, ownerID, from.String()); err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `INSERT INTO public.reusable_question_links (owner_id, from_id, to_id, type) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, ownerID, from, to.ID, typ)
	if err != nil {
		return err
	}
	s.bumpOwner(ownerID, false)
	return nil
}

// RemoveLink deletes one link.
func (s *Service) RemoveLink(ctx context.Context, ownerID uuid.UUID, role string, linkID uuid.UUID) error {
	if err := requireRecruiter(role); err != nil {
		return err
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM public.reusable_question_links WHERE id=$1 AND owner_id=$2`, linkID, ownerID)
	if err != nil {
		return err
	}
	s.bumpOwner(ownerID, false)
	return nil
}

// Performance returns the interview statistics of one of the caller's bank questions.
func (s *Service) Performance(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID) (Performance, error) {
	if err := requireRecruiter(role); err != nil {
		return Performance{}, err
	}
	if s.cache == nil {
		return s.store.performance(ctx, ownerID, id)
	}
	key := fmt.Sprintf("qb2:perf:%s:p%d:o%d:%s",
		ownerID.String(),
		s.cache.Epoch(cache.NSQBankPerf(ownerID)),
		s.cache.Epoch(cache.NSQBankOwner(ownerID)),
		id.String(),
	)
	return cache.GetOrLoad(ctx, s.cache, key, 120*time.Second, func(loadCtx context.Context) (Performance, error) {
		return s.store.performance(loadCtx, ownerID, id)
	})
}

// maxClarificationRunes is the longest approved explanation of a question (KAN-414); migration 000081 repeats it.
const maxClarificationRunes = 600
