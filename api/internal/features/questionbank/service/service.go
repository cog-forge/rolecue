package service

import (
	"context"
	"fmt"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/scope"

	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

const recruiterRole = "recruiter"

// Repository is the persistence contract consumed by question-bank operations.
type Repository interface {
	WriteQuestion(ctx context.Context, recruiterID, postingID uuid.UUID, questionID *uuid.UUID, patch domain.QuestionPatch) (domain.BankQuestion, error)
	ApplyRubric(ctx context.Context, recruiterID, postingID uuid.UUID, request domain.BulkRubricRequest) ([]domain.BankQuestion, error)
	Posting(ctx context.Context, recruiterID, postingID uuid.UUID) (domain.Posting, error)
	CandidateOwnsJD(ctx context.Context, candidateID, jdID uuid.UUID) error
	List(ctx context.Context, jdID uuid.UUID) ([]domain.CoreQuestion, error)
	ListBank(ctx context.Context, jdID, recruiterID uuid.UUID) ([]domain.BankQuestion, error)
	// RubricCatalog is the allowed set for generation: the active system rubrics and the Recruiter's own
	// active rubrics, bounded and in a stable order.
	RubricCatalog(ctx context.Context, recruiterID uuid.UUID) ([]domain.RubricOption, error)
	GenerationInput(ctx context.Context, jdID uuid.UUID) (domain.GenerationInput, error)
	Add(ctx context.Context, recruiterID, postingID uuid.UUID, content string) (domain.BankQuestion, error)
	Update(ctx context.Context, recruiterID, postingID, questionID uuid.UUID, content string) (domain.BankQuestion, error)
	Delete(ctx context.Context, recruiterID, postingID, questionID uuid.UUID) error
	SaveForPosting(ctx context.Context, recruiterID, postingID uuid.UUID, questions []domain.GeneratedQuestion) ([]domain.BankQuestion, error)
	AppendForPosting(ctx context.Context, recruiterID, postingID uuid.UUID, questions []domain.GeneratedQuestion, duplicateThreshold float64, missingMetrics map[uuid.UUID]struct{}, rubricMetrics map[uuid.UUID][]uuid.UUID) ([]domain.BankQuestion, error)
	ImportFromBank(ctx context.Context, recruiterID, postingID uuid.UUID, questionIDs []uuid.UUID) (domain.ImportFromBankResult, error)
	ExistingCoverageBank(ctx context.Context, jdID uuid.UUID) ([]evaluationdomain.CoverageQuestion, error)
	SaveForPractice(ctx context.Context, candidateID, jdID uuid.UUID, questions []domain.GeneratedQuestion) ([]domain.CoreQuestion, error)
	// Coverage is the shared metric-coverage verdict of a posting's bank under its weights (KAN-377).
	Coverage(ctx context.Context, postingID uuid.UUID) (evaluationdomain.CoverageReport, error)
	// DifficultyGaps are the posting's active metrics the bank covers without every difficulty step (KAN-412).
	DifficultyGaps(ctx context.Context, postingID, jdID uuid.UUID) ([]domain.DifficultyGap, error)
	// ActiveMetrics are the metrics a generated bank must cover: the posting's, or the catalog (nil posting).
	ActiveMetrics(ctx context.Context, postingID *uuid.UUID) ([]uuid.UUID, error)
}

// Generator performs one attempt and must not retry internally. The input is untrusted data.
type Generator interface {
	Generate(ctx context.Context, in domain.GenerationInput, count int) (domain.GenerationCandidate, error)
}

type Service struct {
	scope         scope.Checker
	repository    Repository
	generator     Generator
	maxRetries    int
	size          int
	questionLimit int
	// live, when set, supplies the settings an Admin can change (bank size, per-topic minimum, core question
	// limit) on every generation. Without it the startup values stand.
	live bizsettings.Source
	// duplicateThreshold is stamped on every generation input (KAN-384); zero keeps the domain default.
	duplicateThreshold float64
	// budget, when set, charges and releases the Recruiter's daily LLM quota on posting generation so
	// pre-LLM 409 refusals never burn quota.
	budget llmbudget.Guard
	cache  cache.Store
}

// SetScopeChecker turns on the software-engineering scope check of what is saved.
func (s *Service) SetScopeChecker(c scope.Checker) { s.scope = c }

// SetCache installs the optional cache store; nil disables caching.
func (s *Service) SetCache(c cache.Store) { s.cache = c }

func (s *Service) bumpPostingBank(recruiterID, postingID uuid.UUID, includeQBankOwner bool) {
	if s.cache == nil {
		return
	}
	ns := []string{
		cache.NSPosting(postingID),
		cache.NSJobPostingOwner(recruiterID),
		cache.NSModeration(),
		cache.NSRubricsOwner(recruiterID),
	}
	if includeQBankOwner {
		ns = append(ns, cache.NSQBankOwner(recruiterID))
	}
	s.cache.Bump(ns...)
}

// SetLLMBudget configures service-level daily LLM quota enforcement for posting generation.
func (s *Service) SetLLMBudget(guard llmbudget.Guard) {
	s.budget = guard
}

// New builds the service. size is the number of questions to generate; 0 disables generation
// because the product decision on the bank size is still open.
func New(repository Repository, generator Generator, maxRetries, size int) (*Service, error) {
	if repository == nil {
		return nil, fmt.Errorf("question bank repository is required")
	}
	if generator == nil {
		return nil, fmt.Errorf("question generator is required")
	}
	if maxRetries < 0 || maxRetries > 1 {
		return nil, fmt.Errorf("question generation max retries must be 0 or 1")
	}
	if size < 0 {
		return nil, fmt.Errorf("question bank size must not be negative")
	}
	return &Service{repository: repository, generator: generator, maxRetries: maxRetries, size: size,
		questionLimit: evaluationdomain.DefaultQuestionLimit}, nil
}

// SetDuplicateThreshold sets the near-duplicate threshold of generated questions (KAN-384). Zero keeps
// domain.DefaultDuplicateThreshold. Set it before the service serves requests.
func (s *Service) SetDuplicateThreshold(threshold float64) {
	s.duplicateThreshold = threshold
}

// SetQuestionLimit sets how many core questions one interview session asks, the limit a generated bank is
// checked against (KAN-377, KAN-378). It must be the value the interview start uses; a value below 1 keeps
// the default.
func (s *Service) SetQuestionLimit(limit int) {
	s.questionLimit = evaluationdomain.ResolveQuestionLimit(limit)
}

// SetSettingsSource makes the bank size, the per-topic minimum and the core question limit follow the live
// business settings. Nil keeps the startup values. Set it before the service serves requests.
func (s *Service) SetSettingsSource(source bizsettings.Source) {
	s.live = source
}

// bankSize is how many core questions a bank generated now has; zero means generation is off.
func (s *Service) bankSize(ctx context.Context) int {
	if s.live != nil {
		return int(s.live.Current(ctx).QuestionBankSize)
	}
	return s.size
}

// limit is the core question limit a generated bank is checked against now.
func (s *Service) limit(ctx context.Context) int {
	return bizsettings.CoreQuestions(ctx, s.live, s.questionLimit)
}

// minPerTopic is the fewest distinct questions a Roadmap topic needs in a bank generated now.
func (s *Service) minPerTopic(ctx context.Context) int {
	if s.live != nil {
		if n := int(s.live.Current(ctx).MinQuestionsPerTopic); n > 0 {
			return n
		}
	}
	return domain.MinQuestionsPerTopic
}

func requireRecruiter(role string) error {
	if role != recruiterRole {
		return apperror.New(apperror.CodeForbidden, "only recruiters can manage a job posting's question bank")
	}
	return nil
}

// List returns the bank of a posting owned by the Recruiter, with whether it can still change.
func (s *Service) List(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID) (domain.Bank, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.Bank{}, err
	}
	load := func(loadCtx context.Context) (domain.Bank, error) {
		posting, err := s.repository.Posting(loadCtx, recruiterID, postingID)
		if err != nil {
			return domain.Bank{}, err
		}
		questions, err := s.repository.ListBank(loadCtx, posting.JDID, recruiterID)
		if err != nil {
			return domain.Bank{}, err
		}
		if questions == nil {
			questions = []domain.BankQuestion{}
		}
		incomplete := 0
		for _, q := range questions {
			if q.GradingIncomplete {
				incomplete++
			}
		}
		coverage, err := s.repository.Coverage(loadCtx, postingID)
		if err != nil {
			return domain.Bank{}, err
		}
		gaps, err := s.repository.DifficultyGaps(loadCtx, postingID, posting.JDID)
		if err != nil {
			return domain.Bank{}, err
		}
		return domain.Bank{
			Coverage:                &coverage,
			DifficultyGaps:          gaps,
			MaxExpectedAnswerLength: domain.MaxExpectedAnswerRunes, MaxExpectedAnswerWords: domain.MaxExpectedAnswerWords, ExpectedAnswerGuidanceWords: domain.ExpectedAnswerPromptWords, MaxBulkQuestions: domain.MaxBulkQuestions,
			Questions:           questions,
			PostingStatus:       posting.Status,
			Editable:            posting.Editable(),
			MaxQuestionLength:   domain.MaxQuestionRunes,
			MaxBankSize:         domain.MaxQuestionBankSize,
			GenerationSize:      s.bankSize(loadCtx),
			TargetQuestionCount: posting.TargetQuestionCount,
			LevelID:             posting.LevelID,
			ReviewSubmitted:     posting.ReviewSubmitted,
			ReviewWithdrawnAt:   posting.ReviewWithdrawnAt,
			// An empty bank is never ready: there is nothing to interview from.
			GradingReady:           len(questions) > 0 && incomplete == 0,
			GradingIncompleteCount: incomplete,
		}, nil
	}
	if s.cache == nil {
		return load(ctx)
	}
	key := fmt.Sprintf("qb:list:%s:%s:e%d:rg%d:ro%d",
		recruiterID.String(),
		postingID.String(),
		s.cache.Epoch(cache.NSPosting(postingID)),
		s.cache.Epoch(cache.NSRubricsGlobal()),
		s.cache.Epoch(cache.NSRubricsOwner(recruiterID)),
	)
	bank, err := cache.GetOrLoad(ctx, s.cache, key, 60*time.Second, load)
	if err != nil {
		return domain.Bank{}, err
	}
	// Overlay live GenerationSize on a value copy for 0ms staleness when business settings change.
	bank.GenerationSize = s.bankSize(ctx)
	return bank, nil
}

// Generate writes or tops up the bank of an owned editable posting using default target-aware sizing.
func (s *Service) Generate(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID) (domain.BankMutation, error) {
	return s.GenerateWithCount(ctx, recruiterID, role, postingID, nil)
}

// GenerateWithCount generates or fills remaining questions for an owned editable posting (capped at 1..min(50, 100-current)).
// It enforces service-level llmbudget.Consume/Release so pre-LLM refusals (locked, cap reached, unconfirmed requirements)
// never burn daily quota.
func (s *Service) GenerateWithCount(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, requestedCount *int) (domain.BankMutation, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.BankMutation{}, err
	}
	if err := s.requireEnabled(ctx); err != nil {
		return domain.BankMutation{}, err
	}
	if requestedCount != nil && (*requestedCount < 1 || *requestedCount > domain.MaxGeneratePerCall) {
		return domain.BankMutation{}, invalid("count must be between 1 and 50")
	}
	posting, err := s.repository.Posting(ctx, recruiterID, postingID)
	if err != nil {
		return domain.BankMutation{}, err
	}
	if !posting.Editable() {
		return domain.BankMutation{}, apperror.New(apperror.CodeQuestionBankLocked, "the question bank can only be changed while the job posting is pending or rejected")
	}

	existing, err := s.repository.List(ctx, posting.JDID)
	if err != nil {
		return domain.BankMutation{}, err
	}
	if len(existing) >= domain.MaxQuestionBankSize {
		return domain.BankMutation{}, apperror.New(apperror.CodeQuestionBankLimitReached, "a job posting can have at most 100 interview questions")
	}
	remaining := domain.MaxQuestionBankSize - len(existing)

	count := s.resolvePostingGenerateCount(ctx, posting, len(existing), requestedCount, remaining)
	if count < 1 {
		return domain.BankMutation{}, apperror.New(apperror.CodeQuestionBankLimitReached, "a job posting can have at most 100 interview questions")
	}

	// Pre-check confirmed requirements before consuming LLM quota.
	preInput, err := s.repository.GenerationInput(ctx, posting.JDID)
	if err != nil {
		return domain.BankMutation{}, err
	}
	if len(preInput.Requirements) == 0 {
		return domain.BankMutation{}, apperror.New(apperror.CodeRequirementsNotConfirmed, "confirm the job description requirements before generating questions")
	}

	existingContents := make([]string, 0, len(existing))
	for _, q := range existing {
		existingContents = append(existingContents, q.Content)
	}
	existingCoverage, err := s.repository.ExistingCoverageBank(ctx, posting.JDID)
	if err != nil {
		return domain.BankMutation{}, err
	}
	missingMetricSet := make(map[uuid.UUID]struct{})
	var uncoveredMetricNames []string
	if covReport, covErr := s.repository.Coverage(ctx, postingID); covErr == nil && covReport.Assessed {
		for _, m := range covReport.MissingMetrics {
			missingMetricSet[m.ID] = struct{}{}
			if m.Name != "" {
				uncoveredMetricNames = append(uncoveredMetricNames, m.Name)
			}
		}
	}

	// Reserve daily LLM budget right before calling the provider; release on pre-LLM errors.
	if s.budget != nil {
		if err := s.budget.Consume(ctx, recruiterID); err != nil {
			return domain.BankMutation{}, err
		}
	}

	var rubrics []domain.RubricOption
	questions, err := s.draft(ctx, posting.JDID, &recruiterID, &postingID, nil, false, func(in *domain.GenerationInput) {
		in.Size = count
		in.Existing = existingContents
		if len(existingContents) > 0 {
			in.FocusRequirements, in.PromptExisting = planTopUp(in.Requirements, existingContents, count)
		}
		in.ExistingCoverage = existingCoverage
		in.UncoveredMetricNames = uncoveredMetricNames
	})
	if err != nil {
		// Release budget only when the failure happened before any provider call (e.g. validation/catalog read).
		if s.budget != nil && !isProviderAttemptError(err) {
			_ = s.budget.Release(ctx, recruiterID)
		}
		return domain.BankMutation{}, err
	}
	if len(missingMetricSet) > 0 {
		rubrics, _ = s.repository.RubricCatalog(ctx, recruiterID)
	}
	rubricMetrics := make(map[uuid.UUID][]uuid.UUID, len(rubrics))
	for _, r := range rubrics {
		rubricMetrics[r.ID] = r.MetricIDs()
	}

	saved, err := s.repository.AppendForPosting(ctx, recruiterID, postingID, questions, s.duplicateThreshold, missingMetricSet, rubricMetrics)
	if err != nil {
		return domain.BankMutation{}, err
	}
	s.bumpPostingBank(recruiterID, postingID, false)
	return s.bankMutationResponse(ctx, recruiterID, postingID, saved), nil
}

func (s *Service) resolvePostingGenerateCount(ctx context.Context, posting domain.Posting, current int, requested *int, remaining int) int {
	var count int
	switch {
	case requested != nil:
		count = *requested
	case posting.TargetQuestionCount != nil && int(*posting.TargetQuestionCount) > current:
		count = int(*posting.TargetQuestionCount) - current
	case current == 0:
		count = s.bankSize(ctx)
	default:
		count = domain.DefaultTopUpCount
	}
	if count > domain.MaxGeneratePerCall {
		count = domain.MaxGeneratePerCall
	}
	if count > remaining {
		count = remaining
	}
	return count
}

func isProviderAttemptError(err error) bool {
	return apperror.IsCode(err, apperror.CodeQuestionGenerationFailed) ||
		apperror.IsCode(err, apperror.CodeInvalidQuestionGenerationOutput) ||
		apperror.IsCode(err, apperror.CodeAIServiceBusy)
}

// ImportFromBank snapshots 1..50 ready items from the Recruiter's private Question Bank into an editable posting.
func (s *Service) ImportFromBank(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, questionIDs []uuid.UUID) (domain.ImportFromBankResult, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.ImportFromBankResult{}, err
	}
	if len(questionIDs) == 0 || len(questionIDs) > domain.MaxImportPerCall {
		return domain.ImportFromBankResult{}, invalid("select 1 to 50 questions to import")
	}
	for _, id := range questionIDs {
		if id == uuid.Nil {
			return domain.ImportFromBankResult{}, invalid("invalid question_id")
		}
	}
	res, err := s.repository.ImportFromBank(ctx, recruiterID, postingID, questionIDs)
	if err != nil {
		return domain.ImportFromBankResult{}, err
	}
	s.bumpPostingBank(recruiterID, postingID, true)
	res.Coverage = s.coverageAfterWrite(ctx, postingID)
	return res, nil
}

func (s *Service) bankMutationResponse(ctx context.Context, recruiterID, postingID uuid.UUID, questions []domain.BankQuestion) domain.BankMutation {
	mut := domain.BankMutation{
		Questions: questions,
		Coverage:  s.coverageAfterWrite(ctx, postingID),
	}
	if posting, err := s.repository.Posting(ctx, recruiterID, postingID); err == nil {
		mut.ReviewSubmitted = posting.ReviewSubmitted
		mut.ReviewWithdrawnAt = posting.ReviewWithdrawnAt
	}
	return mut
}

// GenerateForPractice writes the bank of a Candidate's own practice JD. There is deliberately no
// route for it: Candidates never see the bank, and the confirm-requirements flow calls this.
func (s *Service) GenerateForPractice(ctx context.Context, candidateID, jdID uuid.UUID) ([]domain.CoreQuestion, error) {
	if err := s.requireEnabled(ctx); err != nil {
		return nil, err
	}
	if err := s.repository.CandidateOwnsJD(ctx, candidateID, jdID); err != nil {
		return nil, err
	}
	questions, err := s.draft(ctx, jdID, nil, nil, nil, true)
	if err != nil {
		return nil, err
	}
	return s.repository.SaveForPractice(ctx, candidateID, jdID, questions)
}

// DraftPracticeBank generates, without storing, the practice bank of a Candidate's own profile mapped to the
// given Roadmap topics (KAN-344): every question names one topic and every topic has at least
// MinQuestionsPerTopic distinct questions, or the draft is invalid output. The caller stores the result in the
// same transaction that publishes the topics; an existing bank is that caller's to replace, so it is not an
// error here.
func (s *Service) DraftPracticeBank(ctx context.Context, candidateID, jdID uuid.UUID, topics []domain.RoadmapTopic) ([]domain.GeneratedQuestion, error) {
	if err := s.requireEnabled(ctx); err != nil {
		return nil, err
	}
	if len(topics) == 0 {
		return nil, invalid("a roadmap bank needs at least one topic")
	}
	if err := s.repository.CandidateOwnsJD(ctx, candidateID, jdID); err != nil {
		return nil, err
	}
	return s.draft(ctx, jdID, nil, nil, topics, false)
}

// DraftTopicQuestions generates, without storing, count more practice questions for one Roadmap topic of a
// Candidate's own profile (KAN-347, the top-up before a focused start). The questions already in the bank are
// given to the model as data and dropped when repeated, so the new ones are different from every stored one.
// count is raised to MinQuestionsPerTopic, the smallest batch the topic rule accepts. It is one call with the
// usual retry budget; the caller stores the result and decides what a failure means.
func (s *Service) DraftTopicQuestions(ctx context.Context, candidateID, jdID uuid.UUID, topic domain.RoadmapTopic, count int) ([]domain.GeneratedQuestion, error) {
	if err := s.requireEnabled(ctx); err != nil {
		return nil, err
	}
	if count < 1 {
		return nil, invalid("a top-up needs at least one question")
	}
	if err := s.repository.CandidateOwnsJD(ctx, candidateID, jdID); err != nil {
		return nil, err
	}
	existing, err := s.repository.List(ctx, jdID)
	if err != nil {
		return nil, err
	}
	contents := make([]string, 0, len(existing))
	for _, question := range existing {
		contents = append(contents, question.Content)
	}
	return s.draft(ctx, jdID, nil, nil, []domain.RoadmapTopic{topic}, false, func(in *domain.GenerationInput) {
		in.Size = max(count, in.MinPerTopicOrDefault())
		in.Existing = contents
	})
}

// CurrentBank is the stable read contract for the interview runtime (KAN-56). It is not scoped by
// owner: callers are trusted server code that already authorized the session.
func (s *Service) CurrentBank(ctx context.Context, jdID uuid.UUID) ([]domain.CoreQuestion, error) {
	return s.repository.List(ctx, jdID)
}

// WriteQuestion creates or edits an owned bank question. Legacy content-only requests remain valid.
func (s *Service) WriteQuestion(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, questionID *uuid.UUID, patch domain.QuestionPatch) (domain.QuestionMutation, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.QuestionMutation{}, err
	}
	patch, err := normalizeQuestionPatch(patch)
	if err != nil {
		return domain.QuestionMutation{}, err
	}
	if questionID == nil && patch.Content == nil {
		return domain.QuestionMutation{}, refuse("content is required", "content", apperror.ReasonRequired)
	}
	// The endpoint behind hand-written and edited questions: the scope rule has to run here.
	if patch.Content != nil {
		if err := scope.Refuse(ctx, s.scope, []string{*patch.Content}, scope.Field("content")); err != nil {
			return domain.QuestionMutation{}, err
		}
	}
	question, err := s.repository.WriteQuestion(ctx, recruiterID, postingID, questionID, patch)
	if err != nil {
		return domain.QuestionMutation{}, err
	}
	s.bumpPostingBank(recruiterID, postingID, false)
	mut := domain.QuestionMutation{BankQuestion: question, Coverage: s.coverageAfterWrite(ctx, postingID)}
	if posting, pErr := s.repository.Posting(ctx, recruiterID, postingID); pErr == nil {
		mut.ReviewSubmitted = posting.ReviewSubmitted
		mut.ReviewWithdrawnAt = posting.ReviewWithdrawnAt
	}
	return mut, nil
}

func (s *Service) ApplyRubric(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, request domain.BulkRubricRequest) (domain.BankMutation, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.BankMutation{}, err
	}
	if len(request.QuestionIDs) == 0 || len(request.QuestionIDs) > domain.MaxBulkQuestions || request.RubricID == uuid.Nil {
		return domain.BankMutation{}, invalid("select 1 to 100 questions and a rubric")
	}
	seen := map[uuid.UUID]bool{}
	for _, id := range request.QuestionIDs {
		if id == uuid.Nil || seen[id] || len(request.PreviousRevisions[id]) != 64 {
			return domain.BankMutation{}, invalid("unique questions and their previous revisions are required")
		}
		seen[id] = true
	}
	questions, err := s.repository.ApplyRubric(ctx, recruiterID, postingID, request)
	if err != nil {
		return domain.BankMutation{}, err
	}
	s.bumpPostingBank(recruiterID, postingID, false)
	return s.bankMutationResponse(ctx, recruiterID, postingID, questions), nil
}

// coverageAfterWrite is the coverage of the bank right after a write that already committed. A failed read
// leaves it null rather than failing a write that succeeded: the bank view reads the coverage on its own.
func (s *Service) coverageAfterWrite(ctx context.Context, postingID uuid.UUID) *evaluationdomain.CoverageReport {
	report, err := s.repository.Coverage(ctx, postingID)
	if err != nil {
		logger.FromContext(ctx).Warn("bank coverage unavailable after a write", logger.Op("questionbank.coverage"),
			logger.String("posting_id", postingID.String()), logger.Cause(err))
		return nil
	}
	return &report
}

func (s *Service) Add(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, content string) (domain.BankQuestion, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.BankQuestion{}, err
	}
	content, err := normalizeContent(content)
	if err != nil {
		return domain.BankQuestion{}, err
	}
	if err := scope.Refuse(ctx, s.scope, []string{content}, scope.Field("content")); err != nil {
		return domain.BankQuestion{}, err
	}
	q, err := s.repository.Add(ctx, recruiterID, postingID, content)
	if err != nil {
		return domain.BankQuestion{}, err
	}
	s.bumpPostingBank(recruiterID, postingID, false)
	return q, nil
}

func (s *Service) Update(ctx context.Context, recruiterID uuid.UUID, role string, postingID, questionID uuid.UUID, content string) (domain.BankQuestion, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.BankQuestion{}, err
	}
	content, err := normalizeContent(content)
	if err != nil {
		return domain.BankQuestion{}, err
	}
	if err := scope.Refuse(ctx, s.scope, []string{content}, scope.Field("content")); err != nil {
		return domain.BankQuestion{}, err
	}
	q, err := s.repository.Update(ctx, recruiterID, postingID, questionID, content)
	if err != nil {
		return domain.BankQuestion{}, err
	}
	s.bumpPostingBank(recruiterID, postingID, false)
	return q, nil
}

func (s *Service) Delete(ctx context.Context, recruiterID uuid.UUID, role string, postingID, questionID uuid.UUID) error {
	if err := requireRecruiter(role); err != nil {
		return err
	}
	if err := s.repository.Delete(ctx, recruiterID, postingID, questionID); err != nil {
		return err
	}
	s.bumpPostingBank(recruiterID, postingID, true)
	return nil
}

func (s *Service) requireEnabled(ctx context.Context) error {
	if s.bankSize(ctx) == 0 {
		return apperror.New(apperror.CodeQuestionBankUnavailable, "question bank generation is not configured")
	}
	return nil
}

// draft checks the cheap preconditions before spending an LLM call, then asks the model. Every draft carries
// the rubric catalog and asks for a rubric and an expected answer per question in the same single call, so
// every session can be graded (KAN-334). A Recruiter's draft may use the active system templates and the
// Recruiter's own rubrics; a Candidate's practice draft (recruiterID nil) only the active system templates,
// because a Candidate has no rubrics of their own. The rubric and the expected answer stay server-side.
func (s *Service) draft(ctx context.Context, jdID uuid.UUID, recruiterID, postingID *uuid.UUID, topics []domain.RoadmapTopic, requireEmpty bool, options ...func(*domain.GenerationInput)) ([]domain.GeneratedQuestion, error) {
	if requireEmpty {
		existing, err := s.repository.List(ctx, jdID)
		if err != nil {
			return nil, err
		}
		if len(existing) > 0 {
			return nil, apperror.New(apperror.CodeQuestionBankExists, "this job description already has a question bank")
		}
	}
	input, err := s.repository.GenerationInput(ctx, jdID)
	if err != nil {
		return nil, err
	}
	if len(input.Requirements) == 0 {
		return nil, apperror.New(apperror.CodeRequirementsNotConfirmed, "confirm the job description requirements before generating questions")
	}
	input.Grading = true
	input.Topics = topics
	input.MinPerTopic = s.minPerTopic(ctx)
	for _, option := range options {
		option(&input)
	}
	if input.Rubrics, err = s.repository.RubricCatalog(ctx, rubricOwner(recruiterID)); err != nil {
		return nil, err
	}
	// The metrics the bank must be able to cover, read before the model call like the catalog is: a posting's
	// active metrics, or the whole catalog for a practice bank (nil posting).
	if input.ActiveMetrics, err = s.repository.ActiveMetrics(ctx, postingID); err != nil {
		return nil, err
	}
	requested := input.Size
	if requested <= 0 {
		requested = s.bankSize(ctx)
	}
	done := logger.Start(ctx, "questionbank.generate", logger.String("jd_id", jdID.String()),
		logger.Int("requested", requested), logger.Int("topics", len(topics)), logger.Int("requirements", len(input.Requirements)), logger.Int("rubrics", len(input.Rubrics)))
	questions, err := s.generateWithRetry(ctx, input, recruiterID != nil)
	done(err, logger.Int("count", len(questions)))
	return questions, err
}

// systemRubricsOnly is the owner passed to the rubric queries for a practice bank. No rubric is owned by the
// nil id, so the "system or owned" rule of those queries leaves the active system templates only.
var systemRubricsOnly = uuid.Nil

// rubricOwner is the owner whose private rubrics a draft may use: the Recruiter, or nobody for practice.
func rubricOwner(recruiterID *uuid.UUID) uuid.UUID {
	if recruiterID == nil {
		return systemRubricsOnly
	}
	return *recruiterID
}
