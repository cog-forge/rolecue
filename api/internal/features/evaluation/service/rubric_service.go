package service

import (
	"context"
	"fmt"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

const copyNamePrefix = "Duplicate of "

var questionTypeSlug = regexp.MustCompile(`^[a-z][a-z0-9_]*$`)

// RubricRepository is the persistence contract of rubric management. Reads take the caller's access and apply
// the visibility rule in SQL, so a rubric the caller may not see is reported as not found. UpdateRubric,
// DeleteRubric and CopyRubric run in one transaction under the rubric's row lock; the repository decides
// stale tokens (RUBRIC_STALE), locked content (RUBRIC_LOCKED) and referenced deletes (RUBRIC_IN_USE) there.
type RubricRepository interface {
	ListMetrics(ctx context.Context) ([]domain.Metric, error)
	ListRubrics(ctx context.Context, access domain.RubricAccess, query domain.RubricListQuery) ([]domain.Rubric, int64, error)
	GetRubric(ctx context.Context, access domain.RubricAccess, id uuid.UUID) (domain.Rubric, error)
	CreateRubric(ctx context.Context, write domain.RubricWrite) (domain.Rubric, error)
	CopyRubric(ctx context.Context, access domain.RubricAccess, sourceID uuid.UUID, copy domain.RubricCopy) (domain.Rubric, error)
	UpdateRubric(ctx context.Context, id uuid.UUID, update domain.RubricUpdate) (domain.Rubric, []domain.WithdrawnPosting, error)
	DeleteRubric(ctx context.Context, id uuid.UUID) error
}

// Rubrics manages scoring rubrics. It is separate from Service (posting weights) and Scoring (interviews).
//
// Who may do what: an Admin manages system rubrics and cannot see a Recruiter's private ones. A Recruiter reads
// the active system rubrics and their own, copies either, and changes only their own. A system rubric that a
// Recruiter may read but not change answers 403; a rubric they may not see at all answers 404, the same as a
// missing id.
type Rubrics struct {
	repository RubricRepository
	cache      cache.Store
}

// SetCache installs the optional cache store; nil disables caching.
func (s *Rubrics) SetCache(c cache.Store) { s.cache = c }

func (s *Rubrics) bumpWrite(access domain.RubricAccess) {
	if s.cache == nil {
		return
	}
	if access.Role == domain.RubricRoleAdmin {
		s.cache.Bump(cache.NSRubricsGlobal())
		return
	}
	s.cache.Bump(cache.NSRubricsOwner(access.UserID), cache.NSQBankOwner(access.UserID))
}

// bumpWithdrawn drops the caches that still show a posting archiving the rubric took out of the Admin queue:
// the Admin queue itself, the owner's postings list and the posting's own detail.
func (s *Rubrics) bumpWithdrawn(withdrawn []domain.WithdrawnPosting) {
	if s.cache == nil || len(withdrawn) == 0 {
		return
	}
	namespaces := []string{cache.NSModeration()}
	for _, posting := range withdrawn {
		namespaces = append(namespaces, cache.NSJobPostingOwner(posting.RecruiterID), cache.NSPosting(posting.PostingID))
	}
	s.cache.Bump(namespaces...)
}

// NewRubrics builds the rubric management service.
func NewRubrics(repository RubricRepository) (*Rubrics, error) {
	if repository == nil {
		return nil, fmt.Errorf("rubric repository is required")
	}
	return &Rubrics{repository: repository}, nil
}

func rubricAccess(userID uuid.UUID, role string) (domain.RubricAccess, error) {
	if role != domain.RubricRoleAdmin && role != domain.RubricRoleRecruiter {
		return domain.RubricAccess{}, apperror.New(apperror.CodeForbidden, "only administrators and recruiters can use rubrics")
	}
	return domain.RubricAccess{UserID: userID, Role: role}, nil
}

// canManage reports whether the caller may change, archive or delete the rubric.
func canManage(access domain.RubricAccess, rubric domain.Rubric) bool {
	switch access.Role {
	case domain.RubricRoleAdmin:
		return rubric.Scope == domain.RubricScopeSystem
	case domain.RubricRoleRecruiter:
		return rubric.Scope == domain.RubricScopeRecruiter && rubric.OwnerID != nil && *rubric.OwnerID == access.UserID
	}
	return false
}

// present adds what depends on the caller: ownership, the right to manage and, for managers only, how many
// questions use the rubric. Usage of a system rubric across all Recruiters is not shown to a Recruiter.
func present(access domain.RubricAccess, rubric domain.Rubric) domain.Rubric {
	rubric.IsOwn = rubric.OwnerID != nil && *rubric.OwnerID == access.UserID
	rubric.CanManage = canManage(access, rubric)
	rubric.Locked, rubric.ReferenceCount = false, nil
	if rubric.CanManage {
		references := rubric.References
		rubric.ReferenceCount = &references
		rubric.Locked = domain.RubricLocked(references)
	}
	return rubric
}

// scopeFor is the scope and owner a new rubric gets: the caller's role decides, never the request.
func scopeFor(access domain.RubricAccess) (string, *uuid.UUID) {
	if access.Role == domain.RubricRoleAdmin {
		return domain.RubricScopeSystem, nil
	}
	owner := access.UserID
	return domain.RubricScopeRecruiter, &owner
}

type rubricListResult struct {
	items []domain.Rubric
	total int64
}

// List returns the rubrics the caller may see, without their criteria, and the total for paging.
func (s *Rubrics) List(ctx context.Context, userID uuid.UUID, role string, query domain.RubricListQuery) ([]domain.Rubric, int64, error) {
	access, err := rubricAccess(userID, role)
	if err != nil {
		return nil, 0, err
	}
	query, err = normalizeListQuery(query)
	if err != nil {
		return nil, 0, err
	}
	load := func(loadCtx context.Context) (rubricListResult, error) {
		rubrics, total, err := s.repository.ListRubrics(loadCtx, access, query)
		if err != nil {
			return rubricListResult{}, err
		}
		for i := range rubrics {
			rubrics[i] = present(access, rubrics[i])
		}
		return rubricListResult{items: rubrics, total: total}, nil
	}
	if s.cache == nil {
		res, err := load(ctx)
		return res.items, res.total, err
	}
	key := fmt.Sprintf("rubric:list:%s:%s:rg%d:ro%d:%s",
		access.Role,
		access.UserID.String(),
		s.cache.Epoch(cache.NSRubricsGlobal()),
		s.cache.Epoch(cache.NSRubricsOwner(access.UserID)),
		cache.HashKey(query),
	)
	res, err := cache.GetOrLoad(ctx, s.cache, key, 60*time.Second, load)
	if err != nil {
		return nil, 0, err
	}
	if res.items == nil {
		return nil, res.total, nil
	}
	out := make([]domain.Rubric, len(res.items))
	copy(out, res.items)
	return out, res.total, nil
}

func normalizeListQuery(query domain.RubricListQuery) (domain.RubricListQuery, error) {
	switch query.Scope {
	case "", domain.RubricListSystem, domain.RubricListOwn:
	default:
		return query, validationError("scope must be system or own")
	}
	switch query.Status {
	case "":
		query.Status = domain.RubricStatusActive
	case domain.RubricStatusActive, domain.RubricStatusArchived, domain.RubricStatusAll:
	default:
		return query, validationError("status must be active, archived or all")
	}
	if query.QuestionType != "" && !validQuestionType(query.QuestionType) {
		return query, validationError("question_type is not valid")
	}
	if query.Limit == 0 {
		query.Limit = domain.DefaultRubricPageSize
	}
	if query.Limit < 1 || query.Limit > domain.MaxRubricPageSize || query.Offset < 0 {
		return query, validationError("invalid pagination parameters")
	}
	return query, nil
}

// Get returns one rubric with its criteria.
func (s *Rubrics) Get(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID) (domain.Rubric, error) {
	access, err := rubricAccess(userID, role)
	if err != nil {
		return domain.Rubric{}, err
	}
	load := func(loadCtx context.Context) (domain.Rubric, error) {
		rubric, err := s.repository.GetRubric(loadCtx, access, id)
		if err != nil {
			return domain.Rubric{}, err
		}
		return present(access, rubric), nil
	}
	if s.cache == nil {
		return load(ctx)
	}
	key := fmt.Sprintf("rubric:get:%s:%s:%s:rg%d:ro%d",
		access.Role,
		access.UserID.String(),
		id.String(),
		s.cache.Epoch(cache.NSRubricsGlobal()),
		s.cache.Epoch(cache.NSRubricsOwner(access.UserID)),
	)
	return cache.GetOrLoad(ctx, s.cache, key, 60*time.Second, load)
}

// Create makes a rubric from scratch: private for a Recruiter, system for an Admin.
func (s *Rubrics) Create(ctx context.Context, userID uuid.UUID, role string, in domain.RubricCreate) (domain.Rubric, error) {
	access, err := rubricAccess(userID, role)
	if err != nil {
		return domain.Rubric{}, err
	}
	metrics, err := s.metricSet(ctx)
	if err != nil {
		return domain.Rubric{}, err
	}
	write, err := buildRubricWrite(in, metrics)
	if err != nil {
		return domain.Rubric{}, err
	}
	if err := s.requireFreeName(ctx, access, write.Name, uuid.Nil); err != nil {
		return domain.Rubric{}, err
	}
	write.Scope, write.OwnerID = scopeFor(access)
	rubric, err := s.repository.CreateRubric(ctx, write)
	if err != nil {
		return domain.Rubric{}, err
	}
	s.bumpWrite(access)
	return present(access, rubric), nil
}

// Copy creates an independent rubric (and its own copy of the criteria) from a rubric the caller may read. The
// copy belongs to the caller; changing it never changes the source. name is optional.
func (s *Rubrics) Copy(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID, name *string) (domain.Rubric, error) {
	access, err := rubricAccess(userID, role)
	if err != nil {
		return domain.Rubric{}, err
	}
	source, err := s.repository.GetRubric(ctx, access, id)
	if err != nil {
		return domain.Rubric{}, err
	}
	copyName := defaultCopyName(source.Name)
	if name != nil {
		if copyName, err = cleanText("name", *name, domain.MaxRubricNameRunes, true, false); err != nil {
			return domain.Rubric{}, err
		}
		if err := s.requireFreeName(ctx, access, copyName, uuid.Nil); err != nil {
			return domain.Rubric{}, err
		}
	}
	scope, owner := scopeFor(access)
	rubric, err := s.repository.CopyRubric(ctx, access, id, domain.RubricCopy{Name: copyName, Scope: scope, OwnerID: owner})
	if err != nil {
		return domain.Rubric{}, err
	}
	s.bumpWrite(access)
	return present(access, rubric), nil
}

// Update changes some fields of a rubric the caller manages. The request must carry the updated_at it read;
// a rubric saved by someone else since then is RUBRIC_STALE. Content changes are refused while the rubric is
// locked; archiving or restoring is always allowed.
func (s *Rubrics) Update(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID, patch domain.RubricPatch) (domain.Rubric, error) {
	access, err := rubricAccess(userID, role)
	if err != nil {
		return domain.Rubric{}, err
	}
	current, err := s.repository.GetRubric(ctx, access, id)
	if err != nil {
		return domain.Rubric{}, err
	}
	if !canManage(access, current) {
		return domain.Rubric{}, apperror.New(apperror.CodeForbidden, "system rubrics can only be changed by an administrator, and private rubrics only by their owner")
	}
	var metrics map[uuid.UUID]bool
	if patch.Criteria != nil {
		if metrics, err = s.metricSet(ctx); err != nil {
			return domain.Rubric{}, err
		}
	}
	update, err := buildRubricUpdate(patch, metrics)
	if err != nil {
		return domain.Rubric{}, err
	}
	if update.Name != nil && !strings.EqualFold(*update.Name, current.Name) {
		if err := s.requireFreeName(ctx, access, *update.Name, id); err != nil {
			return domain.Rubric{}, err
		}
	}
	rubric, withdrawn, err := s.repository.UpdateRubric(ctx, id, update)
	if err != nil {
		return domain.Rubric{}, err
	}
	s.bumpWrite(access)
	s.bumpWithdrawn(withdrawn)
	return present(access, rubric), nil
}

// Delete removes a rubric the caller manages. A rubric that questions still use cannot be deleted
// (RUBRIC_IN_USE): archive it instead.
func (s *Rubrics) Delete(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID) error {
	access, err := rubricAccess(userID, role)
	if err != nil {
		return err
	}
	current, err := s.repository.GetRubric(ctx, access, id)
	if err != nil {
		return err
	}
	if !canManage(access, current) {
		return apperror.New(apperror.CodeForbidden, "system rubrics can only be deleted by an administrator, and private rubrics only by their owner")
	}
	if err := s.repository.DeleteRubric(ctx, id); err != nil {
		return err
	}
	s.bumpWrite(access)
	return nil
}

func (s *Rubrics) metricSet(ctx context.Context) (map[uuid.UUID]bool, error) {
	var metrics []domain.Metric
	var err error
	if s.cache != nil {
		key := fmt.Sprintf("eval:metrics:e%d", s.cache.Epoch(cache.NSEvalMetrics()))
		metrics, err = cache.GetOrLoad(ctx, s.cache, key, 10*time.Minute, func(loadCtx context.Context) ([]domain.Metric, error) {
			return s.repository.ListMetrics(loadCtx)
		})
	} else {
		metrics, err = s.repository.ListMetrics(ctx)
	}
	if err != nil {
		return nil, err
	}
	set := make(map[uuid.UUID]bool, len(metrics))
	for _, metric := range metrics {
		set[metric.ID] = true
	}
	return set, nil
}

func validationError(format string, args ...any) error {
	return apperror.New(apperror.CodeValidation, fmt.Sprintf(format, args...))
}

func validQuestionType(value string) bool {
	return utf8.RuneCountInString(value) <= domain.MaxRubricQuestionTypeRunes && questionTypeSlug.MatchString(value)
}

func defaultCopyName(source string) string {
	room := domain.MaxRubricNameRunes - utf8.RuneCountInString(copyNamePrefix)
	runes := []rune(strings.TrimSpace(source))
	if len(runes) > room {
		runes = runes[:room]
	}
	return copyNamePrefix + strings.TrimSpace(string(runes))
}

// cleanText checks one text field and returns it trimmed. It must be valid UTF-8 without control characters
// (line breaks and tabs are allowed only when multiline) and within max runes; required text may not be blank.
// An AI grades by these words, so a dot is not a guide.
const (
	minRubricNameRunes   = 3
	minScoringGuideRunes = 20
)

func cleanText(field, value string, max int, required, multiline bool) (string, error) {
	if !utf8.ValidString(value) {
		return "", validationError("%s must be valid UTF-8 text", field)
	}
	for _, r := range value {
		lineBreakOrTab := r == '\n' || r == '\r' || r == '\t'
		if unicode.IsControl(r) && (!multiline || !lineBreakOrTab) {
			return "", validationError("%s must not contain control characters", field)
		}
	}
	value = strings.TrimSpace(value)
	if required && value == "" {
		return "", validationError("%s is required", field)
	}
	if utf8.RuneCountInString(value) > max {
		return "", validationError("%s must be at most %d characters", field, max)
	}
	return value, nil
}

func requiredText(field string, value *string, max int, multiline bool) (string, error) {
	if value == nil {
		return "", validationError("%s is required", field)
	}
	return cleanText(field, *value, max, true, multiline)
}

// requireFreeName refuses a name the caller already sees on another guide, system ones included: two guides
// with one name cannot be told apart where a question picks its guide.
func (s *Rubrics) requireFreeName(ctx context.Context, access domain.RubricAccess, name string, except uuid.UUID) error {
	query, err := normalizeListQuery(domain.RubricListQuery{Search: name, Limit: 100})
	if err != nil {
		// A name too long to search for is longer than any stored name.
		return nil
	}
	found, _, err := s.repository.ListRubrics(ctx, access, query)
	if err != nil {
		return err
	}
	for _, rubric := range found {
		if rubric.ID != except && strings.EqualFold(rubric.Name, name) {
			return apperror.Invalid("a scoring guide with this name already exists", apperror.Field("name", apperror.ReasonDuplicate))
		}
	}
	return nil
}

func buildRubricWrite(in domain.RubricCreate, metrics map[uuid.UUID]bool) (domain.RubricWrite, error) {
	name, err := requiredText("name", in.Name, domain.MaxRubricNameRunes, false)
	if err != nil {
		return domain.RubricWrite{}, err
	}
	if !textsafe.Meaningful(name, minRubricNameRunes) {
		return domain.RubricWrite{}, validationError("name must be at least %d characters and contain a letter", minRubricNameRunes)
	}
	description := ""
	if in.Description != nil {
		if description, err = cleanText("description", *in.Description, domain.MaxRubricDescriptionRunes, false, true); err != nil {
			return domain.RubricWrite{}, err
		}
	}
	questionType, err := requiredQuestionType(in.QuestionType)
	if err != nil {
		return domain.RubricWrite{}, err
	}
	criteria, err := buildCriteria(in.Criteria, metrics, false)
	if err != nil {
		return domain.RubricWrite{}, err
	}
	return domain.RubricWrite{Name: name, Description: description, QuestionType: questionType, Criteria: criteria}, nil
}

func requiredQuestionType(value *string) (string, error) {
	if value == nil {
		return "", validationError("question_type is required")
	}
	if !validQuestionType(strings.TrimSpace(*value)) {
		return "", validationError("question_type must be a lower-case slug such as concept_explanation (at most %d characters)", domain.MaxRubricQuestionTypeRunes)
	}
	return strings.TrimSpace(*value), nil
}

func buildRubricUpdate(patch domain.RubricPatch, metrics map[uuid.UUID]bool) (domain.RubricUpdate, error) {
	if patch.UpdatedAt == nil {
		return domain.RubricUpdate{}, validationError("updated_at is required: send the value you read")
	}
	update := domain.RubricUpdate{ExpectedUpdatedAt: *patch.UpdatedAt, IsActive: patch.IsActive}
	if patch.Name != nil {
		name, err := requiredText("name", patch.Name, domain.MaxRubricNameRunes, false)
		if err != nil {
			return domain.RubricUpdate{}, err
		}
		if !textsafe.Meaningful(name, minRubricNameRunes) {
			return domain.RubricUpdate{}, validationError("name must be at least %d characters and contain a letter", minRubricNameRunes)
		}
		update.Name = &name
	}
	if patch.Description != nil {
		description, err := cleanText("description", *patch.Description, domain.MaxRubricDescriptionRunes, false, true)
		if err != nil {
			return domain.RubricUpdate{}, err
		}
		update.Description = &description
	}
	if patch.QuestionType != nil {
		questionType, err := requiredQuestionType(patch.QuestionType)
		if err != nil {
			return domain.RubricUpdate{}, err
		}
		update.QuestionType = &questionType
	}
	if patch.Criteria != nil {
		criteria, err := buildCriteria(*patch.Criteria, metrics, true)
		if err != nil {
			return domain.RubricUpdate{}, err
		}
		update.Criteria = &criteria
	}
	if !update.ContentChange() && update.IsActive == nil {
		return domain.RubricUpdate{}, validationError("nothing to change")
	}
	return update, nil
}

// buildCriteria validates the whole criteria set. allowIDs is true on an update, where an ID keeps an existing
// criterion; each ID may appear once.
func buildCriteria(inputs []domain.CriterionInput, metrics map[uuid.UUID]bool, allowIDs bool) ([]domain.CriterionWrite, error) {
	if len(inputs) == 0 || len(inputs) > domain.MaxRubricCriteria {
		return nil, validationError("a rubric needs between 1 and %d criteria", domain.MaxRubricCriteria)
	}
	out := make([]domain.CriterionWrite, 0, len(inputs))
	seen := make(map[uuid.UUID]bool, len(inputs))
	names := make(map[string]bool, len(inputs))
	for i, in := range inputs {
		label := fmt.Sprintf("criteria[%d]", i)
		write := domain.CriterionWrite{}
		if in.ID != nil {
			switch {
			case !allowIDs:
				return nil, validationError("%s.id cannot be set when creating a rubric", label)
			case seen[*in.ID]:
				return nil, validationError("%s.id appears twice", label)
			}
			seen[*in.ID] = true
			id := *in.ID
			write.ID = &id
		}
		if in.MetricID == nil {
			return nil, validationError("%s.metric_id is required", label)
		}
		if !metrics[*in.MetricID] {
			return nil, apperror.New(apperror.CodeEvaluationMetricUnknown, fmt.Sprintf("%s.metric_id is not a metric of the catalog", label))
		}
		write.MetricID = *in.MetricID
		if in.MaxPoints == nil || *in.MaxPoints < 1 || *in.MaxPoints > domain.MaxCriterionPoints {
			return nil, validationError("%s.max_points must be a whole number from 1 to %d", label, domain.MaxCriterionPoints)
		}
		write.MaxPoints = *in.MaxPoints
		var err error
		if write.Name, err = requiredText(label+".name", in.Name, domain.MaxCriterionNameRunes, false); err == nil && !textsafe.Meaningful(write.Name, minRubricNameRunes) {
			err = validationError("%s.name must be at least %d characters and contain a letter", label, minRubricNameRunes)
		}
		if err != nil {
			return nil, err
		}
		if names[strings.ToLower(write.Name)] {
			return nil, validationError("%s.name is used by another criterion of this rubric", label)
		}
		names[strings.ToLower(write.Name)] = true
		if write.ScoringGuide, err = requiredText(label+".scoring_guide", in.ScoringGuide, domain.MaxScoringGuideRunes, true); err == nil && !textsafe.Meaningful(write.ScoringGuide, minScoringGuideRunes) {
			err = validationError("%s.scoring_guide must say how to score, in at least %d characters", label, minScoringGuideRunes)
		}
		if err != nil {
			return nil, err
		}
		out = append(out, write)
	}
	return out, nil
}
