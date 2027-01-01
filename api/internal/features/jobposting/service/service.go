package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/scope"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

const recruiterRole = "recruiter"

// Repository is the persistence contract consumed by Job Posting operations. Every method is
// scoped to the Recruiter; a posting owned by someone else is reported as not found.
type Repository interface {
	// Create and Update claim the uploaded PDF's key for the Recruiter in the same transaction as
	// the write, refusing a key issued to someone else or already used.
	Create(ctx context.Context, recruiterID uuid.UUID, input domain.NewPosting) (domain.Record, error)
	// RecordUpload binds a key handed out by UploadDocument to the Recruiter who uploaded it.
	RecordUpload(ctx context.Context, recruiterID, key uuid.UUID) error
	List(ctx context.Context, recruiterID uuid.UUID, filter domain.ListFilter) ([]domain.Summary, int64, error)
	Quota(ctx context.Context, recruiterID uuid.UUID) (domain.Quota, error)
	Get(ctx context.Context, recruiterID, id uuid.UUID) (domain.Record, error)
	Update(ctx context.Context, recruiterID, id uuid.UUID, patch domain.Edit, document *domain.NewDocument) error
	// Submit and Resubmit refuse a policyVersion that is not the current Job Posting Policy, and store it with
	// the submission.
	Submit(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string) error
	Resubmit(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string) error
	Withdraw(ctx context.Context, recruiterID, id uuid.UUID) error
}

// DocumentStore keeps the JD PDF; job_descriptions.content_path holds the key it returns. Postings
// created before PDF upload hold a plain-text object under that key instead.
type DocumentStore interface {
	Upload(ctx context.Context, body io.ReadSeeker, contentType string) (string, error)
	Download(ctx context.Context, key string) (storage.Object, error)
	PresignGet(ctx context.Context, key string, ttl time.Duration) (storage.SignedRequest, error)
}

// PDFParser reads the text of a JD PDF. The Role Profile feature's parsers implement it: in production the JD
// model chain reads the page images and Poppler is the fallback, as for Role Profiles.
type PDFParser interface {
	Parse(ctx context.Context, data []byte) (string, error)
}

const (
	pdfContentType = "application/pdf"
	// MaxPDFBytes matches the Role Profile PDF limit.
	MaxPDFBytes     int64 = 5 << 20
	documentLinkTTL       = 5 * time.Minute
)

// InputChecker tells which requirement names do not look like a real skill, technology, tool or domain. It
// never fails: on any error, or when it is off, it returns nothing, so a save is never held up or refused
// by it. title and seniority only give the names some context.
type InputChecker interface {
	Unrecognized(ctx context.Context, title, seniority string, names []string) []string
}

type Service struct {
	scope      scope.Checker
	repository Repository
	notices    *notices
	documents  DocumentStore
	parser     PDFParser
	texts      pdfTexts
	inputs     InputChecker
	questions  QuestionComparer
	cache      cache.Store
	uploads    uploadgrant.Uploads
}

// SetScopeChecker turns on the software-engineering scope check of what is saved.
func (s *Service) SetScopeChecker(c scope.Checker) { s.scope = c }

// SetCache installs the optional cache store; nil disables caching.
func (s *Service) SetCache(c cache.Store) { s.cache = c }

// SetInputChecker turns on the plausibility warnings of a save. Without one, or with nil, a save warns only
// about contact details.
func (s *Service) SetInputChecker(checker InputChecker) { s.inputs = checker }

func New(repository Repository, documents DocumentStore, parser PDFParser) (*Service, error) {
	if repository == nil || documents == nil || parser == nil {
		return nil, fmt.Errorf("job posting repository, document store and PDF parser are required")
	}
	return &Service{repository: repository, documents: documents, parser: parser, texts: newPDFTexts()}, nil
}

// deletionRepository and documentRemover are optional capabilities of the Repository and DocumentStore.
type deletionRepository interface {
	Delete(ctx context.Context, recruiterID, id uuid.UUID) (string, error)
}

type documentRemover interface {
	Delete(ctx context.Context, key string) error
}

// Delete discards the Recruiter's pending or rejected posting that never opened, which frees its place in
// the active posting limit.
func (s *Service) Delete(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) error {
	if err := requireRecruiter(role); err != nil {
		return err
	}
	repository, ok := s.repository.(deletionRepository)
	if !ok {
		return apperror.New(apperror.CodeInternal, "job posting deletion is not configured")
	}
	contentPath, err := repository.Delete(ctx, recruiterID, id)
	if err != nil {
		return err
	}
	if s.cache != nil {
		s.cache.Bump(
			cache.NSJobPostingOwner(recruiterID),
			cache.NSPosting(id),
			cache.NSModeration(),
			cache.NSAdminOverview(),
			cache.NSRecruiterOverview(recruiterID),
		)
	}
	logger.FromContext(ctx).Info("job posting deleted", logger.Op("jobposting.delete"),
		zap.String("posting_id", id.String()), zap.String("user_id", recruiterID.String()))
	// The rows are gone, so a failed file removal is only logged.
	if remover, ok := s.documents.(documentRemover); ok && contentPath != "" {
		if err := remover.Delete(context.WithoutCancel(ctx), contentPath); err != nil {
			logger.FromContext(ctx).Warn("deleted job posting file could not be removed",
				logger.Op("jobposting.delete"), logger.Cause(err))
		}
	}
	return nil
}

func requireRecruiter(role string) error {
	if role != recruiterRole {
		return apperror.New(apperror.CodeForbidden, "only recruiters can manage job postings")
	}
	return nil
}

// UploadDocument stores a JD PDF and returns its ID with the text read from it, so the Recruiter
// can ask for requirement suggestions before creating the posting. The PDF is read before it is
// stored, so an unreadable file leaves nothing behind.
func (s *Service) UploadDocument(ctx context.Context, recruiterID uuid.UUID, role string, data []byte) (domain.Document, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.Document{}, err
	}
	text, err := s.parsePDF(ctx, data)
	if err != nil {
		return domain.Document{}, err
	}
	done := logger.Start(ctx, "jobposting.document_upload", zap.Int("bytes", len(data)))
	key, err := s.documents.Upload(ctx, bytes.NewReader(data), pdfContentType)
	done(err)
	if err != nil {
		return domain.Document{}, storageError(err)
	}
	id, err := uuid.Parse(key)
	if err != nil {
		return domain.Document{}, storageError(err)
	}
	if err := s.repository.RecordUpload(ctx, recruiterID, id); err != nil {
		return domain.Document{}, err
	}
	return domain.Document{DocumentID: key, RawText: text, ContactDetails: contactDetails(text)}, nil
}

// Create reads the uploaded PDF again on the server, so the stored text of a PDF always comes from the
// PDF the Admin will see, never from the client. A JD the Recruiter typed instead is stored as given,
// normalized, with no file.
func (s *Service) Create(ctx context.Context, recruiterID uuid.UUID, role string, input domain.CreateInput) (domain.JobPosting, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.JobPosting{}, err
	}
	input, err := validateCreate(input)
	if err != nil {
		return domain.JobPosting{}, err
	}
	if input.DocumentID != "" {
		if input.RawText, err = s.loadDocument(ctx, input.DocumentID); err != nil {
			return domain.JobPosting{}, err
		}
	}
	if err := scope.Refuse(ctx, s.scope, []string{input.Title}, scope.Field("title")); err != nil {
		return domain.JobPosting{}, err
	}
	if err := s.refuseRequirements(ctx, input.Requirements); err != nil {
		return domain.JobPosting{}, err
	}
	if err := s.refuseDescription(ctx, input.RawText); err != nil {
		return domain.JobPosting{}, err
	}
	record, err := s.repository.Create(ctx, recruiterID, domain.NewPosting{CreateInput: input, ContentPath: input.DocumentID})
	if err != nil {
		return domain.JobPosting{}, err
	}
	if s.cache != nil {
		s.cache.Bump(
			cache.NSJobPostingOwner(recruiterID),
			cache.NSRecruiterOverview(recruiterID),
			cache.NSAdminOverview(),
		)
	}
	posting, err := s.withText(ctx, record)
	if err != nil {
		return domain.JobPosting{}, err
	}
	var names []string
	if !input.RequirementsChecked {
		names = requirementNames(posting.Requirements)
	}
	posting.InputWarnings = s.inputWarnings(ctx, posting, names, true)
	logger.FromContext(ctx).Info("job posting created", logger.Op("jobposting.create"),
		zap.String("posting_id", posting.ID.String()), zap.String("user_id", recruiterID.String()),
		zap.String("status", string(posting.Status)), zap.Int("count", len(posting.Requirements)))
	return posting, nil
}

type listResult struct {
	items []domain.Summary
	total int64
}

func (s *Service) List(ctx context.Context, recruiterID uuid.UUID, role string, filter domain.ListFilter) ([]domain.Summary, int64, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, 0, err
	}
	filter, err := validateFilter(filter)
	if err != nil {
		return nil, 0, err
	}
	load := func(loadCtx context.Context) (listResult, error) {
		items, total, err := s.repository.List(loadCtx, recruiterID, filter)
		if err != nil {
			return listResult{}, err
		}
		return listResult{items: items, total: total}, nil
	}
	if s.cache == nil {
		res, err := load(ctx)
		return res.items, res.total, err
	}
	key := fmt.Sprintf("jp:list:%s:e%d:%s", recruiterID.String(), s.cache.Epoch(cache.NSJobPostingOwner(recruiterID)), cache.HashKey(filter))
	res, err := cache.GetOrLoad(ctx, s.cache, key, 60*time.Second, load)
	if err != nil {
		return nil, 0, err
	}
	if res.items == nil {
		return nil, res.total, nil
	}
	out := make([]domain.Summary, len(res.items))
	copy(out, res.items)
	return out, res.total, nil
}

// Quota is how many active postings the Recruiter holds against their limit.
func (s *Service) Quota(ctx context.Context, recruiterID uuid.UUID, role string) (domain.Quota, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.Quota{}, err
	}
	return s.repository.Quota(ctx, recruiterID)
}

func (s *Service) Get(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.JobPosting, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.JobPosting{}, err
	}
	return s.read(ctx, recruiterID, id)
}

func (s *Service) Update(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID, patch domain.Edit) (domain.JobPosting, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.JobPosting{}, err
	}
	patch, err := validatePatch(patch)
	if err != nil {
		return domain.JobPosting{}, err
	}
	var document *domain.NewDocument
	// The saved posting is read once, before the write: its PDF decides whether the text changes, its
	// requirements tell which names are new, so only those are checked for plausibility, and its location
	// tells whether the contact check has something new to read.
	var current domain.Record
	checkNames := s.inputs != nil && patch.Requirements.Present && !patch.RequirementsChecked
	checkScope := s.scope != nil && patch.Requirements.Present
	checkTitle := s.scope != nil && patch.Title.Present
	if checkNames || checkScope || checkTitle || patch.DocumentID.Present || patch.RawText.Present || patch.Location.Present {
		if current, err = s.repository.Get(ctx, recruiterID, id); err != nil {
			return domain.JobPosting{}, err
		}
	}
	if patch.DocumentID.Present {
		// Resending the PDF the posting already has is not a change.
		if *patch.DocumentID.Value != current.ContentPath {
			// Checked again under the row lock; this only avoids reading the PDF for nothing.
			if current.Status != domain.StatusRejected {
				return domain.JobPosting{}, domain.ErrTextLocked
			}
			text, err := s.loadDocument(ctx, *patch.DocumentID.Value)
			if err != nil {
				return domain.JobPosting{}, err
			}
			document = &domain.NewDocument{ContentPath: *patch.DocumentID.Value, RawText: text}
		}
	}
	if patch.RawText.Present {
		// Resending the typed JD the posting already has is not a change; typed text over a PDF drops the PDF.
		if current.ContentPath != "" || current.StoredText == nil || *current.StoredText != *patch.RawText.Value {
			if current.Status != domain.StatusRejected {
				return domain.JobPosting{}, domain.ErrTextLocked
			}
			document = &domain.NewDocument{RawText: *patch.RawText.Value}
		}
	}
	// Only a changed title is checked, so resubmitting the whole form costs no AI call.
	if checkTitle && *patch.Title.Value != current.Title {
		if err := scope.Refuse(ctx, s.scope, []string{*patch.Title.Value}, scope.Field("title")); err != nil {
			return domain.JobPosting{}, err
		}
	}
	if checkScope {
		if err := s.refuseRequirements(ctx, *patch.Requirements.Value); err != nil {
			return domain.JobPosting{}, err
		}
	}
	if document != nil {
		if err := s.refuseDescription(ctx, document.RawText); err != nil {
			return domain.JobPosting{}, err
		}
	}
	if err := s.repository.Update(ctx, recruiterID, id, patch, document); err != nil {
		return domain.JobPosting{}, err
	}
	if s.cache != nil {
		s.cache.Bump(
			cache.NSJobPostingOwner(recruiterID),
			cache.NSPosting(id),
			cache.NSModeration(),
		)
	}
	posting, err := s.read(ctx, recruiterID, id)
	if err != nil {
		return domain.JobPosting{}, err
	}
	var newNames []string
	if checkNames {
		newNames = newRequirementNames(current.Requirements, *patch.Requirements.Value)
	}
	moved := patch.Location.Present && deref(patch.Location.Value) != deref(current.Location)
	posting.InputWarnings = s.inputWarnings(ctx, posting, newNames, document != nil || moved)
	return posting, nil
}

// Submit sends the Recruiter's prepared posting for Admin review. policyVersion is the Job Posting Policy
// version the Recruiter accepted; the repository refuses any other than the current one. Saving an edit or
// generating the question bank never submits on its own. Repeating it is safe.
func (s *Service) Submit(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID, policyVersion string) (domain.JobPosting, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.JobPosting{}, err
	}
	changed, err := s.submitReporting(ctx, recruiterID, id, policyVersion, false)
	if err != nil {
		return domain.JobPosting{}, err
	}
	if s.cache != nil {
		s.cache.Bump(
			cache.NSJobPostingOwner(recruiterID),
			cache.NSPosting(id),
			cache.NSModeration(),
			cache.NSAdminOverview(),
		)
	}
	logSubmitted(ctx, "jobposting.submit", "job posting submitted", recruiterID, id, domain.StatusPending)
	if changed {
		s.notifyAdmins(ctx, id, "submitted")
	}
	return s.read(ctx, recruiterID, id)
}

// logSubmitted records a posting that went to the Admin queue. from is the status before the call.
func logSubmitted(ctx context.Context, op, message string, recruiterID, id uuid.UUID, from domain.Status) {
	logger.FromContext(ctx).Info(message, logger.Op(op), zap.String("posting_id", id.String()),
		zap.String("user_id", recruiterID.String()), zap.String("from_status", string(from)),
		zap.String("to_status", string(domain.StatusPending)))
}

// Resubmit sends the Recruiter's rejected posting back for Admin review, clearing the old rejection
// reason and the rules it cites. Like Submit it needs the current policy version. Saving an edit never does
// this on its own. Repeating it is safe.
func (s *Service) Resubmit(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID, policyVersion string) (domain.JobPosting, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.JobPosting{}, err
	}
	changed, err := s.submitReporting(ctx, recruiterID, id, policyVersion, true)
	if err != nil {
		return domain.JobPosting{}, err
	}
	if s.cache != nil {
		s.cache.Bump(
			cache.NSJobPostingOwner(recruiterID),
			cache.NSPosting(id),
			cache.NSModeration(),
			cache.NSAdminOverview(),
		)
	}
	logSubmitted(ctx, "jobposting.resubmit", "job posting resubmitted", recruiterID, id, domain.StatusRejected)
	if changed {
		s.notifyAdmins(ctx, id, "resubmitted")
	}
	return s.read(ctx, recruiterID, id)
}

// Withdraw takes the Recruiter's posting out of the Admin queue; it goes back to being prepared and is
// submitted again with Submit. Repeating it is safe.
func (s *Service) Withdraw(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.JobPosting, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.JobPosting{}, err
	}
	if err := s.repository.Withdraw(ctx, recruiterID, id); err != nil {
		return domain.JobPosting{}, err
	}
	if s.cache != nil {
		s.cache.Bump(
			cache.NSJobPostingOwner(recruiterID),
			cache.NSPosting(id),
			cache.NSModeration(),
			cache.NSAdminOverview(),
		)
	}
	logger.FromContext(ctx).Info("job posting withdrawn from review", logger.Op("jobposting.withdraw"),
		zap.String("posting_id", id.String()), zap.String("user_id", recruiterID.String()))
	return s.read(ctx, recruiterID, id)
}

// Document returns a short-lived link to the posting's JD PDF.
func (s *Service) Document(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.DocumentLink, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.DocumentLink{}, err
	}
	record, err := s.repository.Get(ctx, recruiterID, id)
	if err != nil {
		return domain.DocumentLink{}, err
	}
	if record.StoredText == nil || record.ContentPath == "" {
		return domain.DocumentLink{}, apperror.New(apperror.CodeJDNotFound, "This Job Posting has no PDF.")
	}
	link, err := s.documents.PresignGet(ctx, record.ContentPath, documentLinkTTL)
	if err != nil {
		return domain.DocumentLink{}, storageError(err)
	}
	return domain.DocumentLink{URL: link.URL, ExpiresAt: link.ExpiresAt}, nil
}

func (s *Service) read(ctx context.Context, recruiterID, id uuid.UUID) (domain.JobPosting, error) {
	load := func(loadCtx context.Context) (domain.JobPosting, error) {
		record, err := s.repository.Get(loadCtx, recruiterID, id)
		if err != nil {
			return domain.JobPosting{}, err
		}
		return s.withText(loadCtx, record)
	}
	if s.cache == nil {
		return load(ctx)
	}
	key := fmt.Sprintf("jp:detail:%s:%s:e%d", recruiterID.String(), id.String(), s.cache.Epoch(cache.NSPosting(id)))
	return cache.GetOrLoad(ctx, s.cache, key, 60*time.Second, load)
}

// withText fills RawText: from the stored text (of the PDF, or typed with no file), or for an older posting
// from its plain-text object.
func (s *Service) withText(ctx context.Context, record domain.Record) (domain.JobPosting, error) {
	if record.StoredText != nil {
		record.RawText, record.HasDocument = *record.StoredText, record.ContentPath != ""
		return record.JobPosting, nil
	}
	text, err := s.readText(ctx, record.ContentPath)
	if err != nil {
		return domain.JobPosting{}, err
	}
	record.RawText = text
	return record.JobPosting, nil
}

// loadDocument reads back a PDF uploaded through UploadDocument and returns its text.
func (s *Service) loadDocument(ctx context.Context, documentID string) (string, error) {
	object, err := s.documents.Download(ctx, documentID)
	if errors.Is(err, storage.ErrNotFound) || errors.Is(err, storage.ErrInvalidInput) {
		return "", apperror.New(apperror.CodeInvalidPDF, "The JD PDF was not found. Upload it again.")
	}
	if err != nil {
		return "", storageError(err)
	}
	defer func() { _ = object.Body.Close() }()
	if !strings.EqualFold(object.ContentType, pdfContentType) || object.Size > MaxPDFBytes {
		return "", apperror.New(apperror.CodeInvalidPDF, "The JD must be a PDF up to 5 MB. Upload it again.")
	}
	data, err := io.ReadAll(io.LimitReader(object.Body, MaxPDFBytes+1))
	if err != nil {
		return "", storageError(err)
	}
	return s.parsePDF(ctx, data)
}

// parsePDF reads the PDF text and checks it against the same length limits as typed JD text. A PDF already read
// gives back the text of that read (see pdfTexts).
func (s *Service) parsePDF(ctx context.Context, data []byte) (string, error) {
	if int64(len(data)) > MaxPDFBytes {
		return "", apperror.New(apperror.CodePDFTooLarge, "Choose a PDF up to 5 MB.")
	}
	done := logger.Start(ctx, "jobposting.pdf_parse", zap.Int("bytes", len(data)))
	text, err := s.texts.read(ctx, data, s.parser.Parse)
	done(err)
	if err != nil {
		return "", err
	}
	if err := checkText(text); err != nil {
		return "", err
	}
	return text, nil
}

func (s *Service) readText(ctx context.Context, key string) (string, error) {
	object, err := s.documents.Download(ctx, key)
	if err != nil {
		return "", storageError(err)
	}
	defer func() { _ = object.Body.Close() }()
	text, err := io.ReadAll(io.LimitReader(object.Body, maxStoredTextBytes+1))
	if err != nil {
		return "", storageError(err)
	}
	if len(text) > maxStoredTextBytes {
		return "", storageError(fmt.Errorf("stored JD text exceeds %d bytes", maxStoredTextBytes))
	}
	return string(text), nil
}

func storageError(err error) error {
	return apperror.Wrap(apperror.CodeInternal, "job posting file storage failed", err)
}

// inputWarnings returns the remarks about a save, or nil when there are none. It runs after the save, so a
// refused or failed save never pays for it, and its result is never stored. The plausibility check gets names;
// it is fail-open and bounded by its own timeout. The contact check reads the location and the JD text when
// checkContact is set; it is local code, so it runs whether or not the AI check can.
func (s *Service) inputWarnings(ctx context.Context, posting domain.JobPosting, names []string, checkContact bool) *domain.InputWarnings {
	warnings := domain.InputWarnings{UnrecognizedRequirements: []string{}, ContactDetails: []string{}}
	if s.inputs != nil && len(names) > 0 {
		warnings.UnrecognizedRequirements = append(warnings.UnrecognizedRequirements,
			s.inputs.Unrecognized(ctx, posting.Title, string(posting.SeniorityLevel), names)...)
	}
	if checkContact {
		warnings.ContactDetails = contactDetails(deref(posting.Location) + "\n" + posting.RawText)
	}
	if len(warnings.UnrecognizedRequirements)+len(warnings.ContactDetails) == 0 {
		return nil
	}
	return &warnings
}

// contactDetails lists what looks like contact details in text; never nil, so JSON shows [].
func contactDetails(text string) []string {
	return append([]string{}, textsafe.FindContactDetails(text, domain.MaxContactDetails)...)
}

func deref(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func requirementNames(rows []domain.PostingRequirement) []string {
	names := make([]string, 0, len(rows))
	for _, row := range rows {
		names = append(names, row.Name)
	}
	return names
}

// newRequirementNames returns the names of next that the posting did not have before, ignoring case. A
// requirement that only changed its target or type keeps its name and is not checked again.
func newRequirementNames(before, next []domain.PostingRequirement) []string {
	known := make(map[string]bool, len(before))
	for _, row := range before {
		known[strings.ToLower(row.Name)] = true
	}
	var names []string
	for _, row := range next {
		if !known[strings.ToLower(row.Name)] {
			names = append(names, row.Name)
		}
	}
	return names
}

// refuseDescription refuses a JD of another line of work or without meaning. The checker reads its start.
func (s *Service) refuseDescription(ctx context.Context, text string) error {
	return scope.Refuse(ctx, s.scope, []string{text}, scope.Field("raw_text"))
}

// refuseRequirements refuses requirements of another line of work: questions are generated from them.
func (s *Service) refuseRequirements(ctx context.Context, rows []domain.PostingRequirement) error {
	return scope.Refuse(ctx, s.scope, requirementNames(rows), func(i int) string { return fmt.Sprintf("requirements.%d.name", i) })
}
