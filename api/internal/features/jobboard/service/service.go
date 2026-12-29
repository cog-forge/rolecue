package service

import (
	"context"
	"fmt"
	"io"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/jobboard/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

const (
	candidateRole = "candidate"
	// maxFilterLength matches the longest title a Recruiter can save.
	maxFilterLength = 200
	// maxStoredTextBytes matches the Job Posting limit for a JD stored as a text object.
	maxStoredTextBytes = 80_000
	// documentLinkTTL keeps the presigned PDF link valid while a Candidate reads the posting.
	documentLinkTTL = 15 * time.Minute
)

// Repository is the persistence contract of the job board. Posting reads only return rows whose
// status is open; location suggestions can also include the authenticated owner's postings.
type Repository interface {
	Locations(ctx context.Context, owner *uuid.UUID, q string, limit int) ([]string, error)
	ListOpen(ctx context.Context, filter domain.BoardFilter) ([]domain.BoardPosting, int64, error)
	GetOpen(ctx context.Context, candidateID, id uuid.UUID) (domain.BoardRecord, error)
}

// SharedRepository optionally splits the candidate-agnostic open posting body from the
// per-candidate application lookup so the shared body can be cached safely across candidates.
type SharedRepository interface {
	GetOpenShared(ctx context.Context, id uuid.UUID) (domain.BoardRecord, error)
	GetCandidateApplicationID(ctx context.Context, candidateID, postingID uuid.UUID) (*uuid.UUID, error)
}

// TextStore reads the JD of a posting created before PDF upload, kept as a plain-text object,
// and signs short-lived download links for uploaded PDF JDs.
type TextStore interface {
	Download(ctx context.Context, key string) (storage.Object, error)
	PresignGet(ctx context.Context, key string, ttl time.Duration) (storage.SignedRequest, error)
}

type Service struct {
	repository Repository
	texts      TextStore
	cache      cache.Store
}

// SetCache installs the optional cache store; nil disables caching.
func (s *Service) SetCache(c cache.Store) { s.cache = c }

func New(repository Repository, texts TextStore) (*Service, error) {
	if repository == nil || texts == nil {
		return nil, fmt.Errorf("job board repository and text store are required")
	}
	return &Service{repository: repository, texts: texts}, nil
}

func requireCandidate(role string) error {
	if role != candidateRole {
		return apperror.New(apperror.CodeForbidden, "only candidates can browse the job board")
	}
	return nil
}

type listResult struct {
	items []domain.BoardPosting
	total int64
}

// List returns open Job Postings, newest first.
func (s *Service) List(ctx context.Context, role string, filter domain.BoardFilter) ([]domain.BoardPosting, int64, error) {
	if err := requireCandidate(role); err != nil {
		return nil, 0, err
	}
	filter, err := validateFilter(filter)
	if err != nil {
		return nil, 0, err
	}
	load := func(loadCtx context.Context) (listResult, error) {
		items, total, err := s.repository.ListOpen(loadCtx, filter)
		if err != nil {
			return listResult{}, err
		}
		if items == nil {
			items = []domain.BoardPosting{}
		}
		return listResult{items: items, total: total}, nil
	}
	if s.cache == nil {
		res, err := load(ctx)
		return res.items, res.total, err
	}
	key := fmt.Sprintf("jb:list:e%d:%s", s.cache.Epoch(cache.NSJobBoard()), cache.HashKey(filter))
	res, err := cache.GetOrLoad(ctx, s.cache, key, 60*time.Second, load)
	if err != nil {
		return nil, 0, err
	}
	out := make([]domain.BoardPosting, len(res.items))
	copy(out, res.items)
	return out, res.total, nil
}

// Get returns an open Job Posting and whether this Candidate already applied to it.
func (s *Service) Get(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.BoardPostingDetail, error) {
	if err := requireCandidate(role); err != nil {
		return domain.BoardPostingDetail{}, err
	}
	if sharedRepo, ok := s.repository.(SharedRepository); ok {
		loadShared := func(loadCtx context.Context) (domain.BoardPostingDetail, error) {
			record, err := sharedRepo.GetOpenShared(loadCtx, id)
			if err != nil {
				return domain.BoardPostingDetail{}, err
			}
			return s.hydrateDetail(loadCtx, record)
		}
		var detail domain.BoardPostingDetail
		var err error
		if s.cache != nil {
			key := fmt.Sprintf("jb:detail:e%d:%s", s.cache.Epoch(cache.NSJobBoard()), id.String())
			detail, err = cache.GetOrLoad(ctx, s.cache, key, 120*time.Second, loadShared)
		} else {
			detail, err = loadShared(ctx)
		}
		if err != nil {
			return domain.BoardPostingDetail{}, err
		}
		// Copy value and clear any candidate-specific fields before overlaying this candidate's status.
		merged := detail
		merged.AlreadyApplied = false
		merged.ApplicationID = nil
		appID, err := sharedRepo.GetCandidateApplicationID(ctx, candidateID, id)
		if err != nil {
			return domain.BoardPostingDetail{}, err
		}
		if appID != nil {
			idCopy := *appID
			merged.AlreadyApplied = true
			merged.ApplicationID = &idCopy
		}
		return merged, nil
	}
	record, err := s.repository.GetOpen(ctx, candidateID, id)
	if err != nil {
		return domain.BoardPostingDetail{}, err
	}
	return s.hydrateDetail(ctx, record)
}

func (s *Service) hydrateDetail(ctx context.Context, record domain.BoardRecord) (domain.BoardPostingDetail, error) {
	detail := record.BoardPostingDetail
	if detail.Requirements == nil {
		detail.Requirements = []domain.BoardRequirement{}
	}
	if record.StoredText != nil {
		detail.RawText = *record.StoredText
		if record.ContentPath != "" && strings.HasSuffix(strings.ToLower(record.ContentPath), ".pdf") {
			link, err := s.texts.PresignGet(ctx, record.ContentPath, documentLinkTTL)
			if err != nil {
				return domain.BoardPostingDetail{}, storageError(err)
			}
			url := link.URL
			detail.JDDocumentURL = &url
		}
		return detail, nil
	}
	// content_path became nullable with Role Profile drafts; a posting without any JD shows no text.
	if record.ContentPath == "" {
		return detail, nil
	}
	var err error
	if detail.RawText, err = s.readText(ctx, record.ContentPath); err != nil {
		return domain.BoardPostingDetail{}, err
	}
	return detail, nil
}

func (s *Service) readText(ctx context.Context, key string) (string, error) {
	object, err := s.texts.Download(ctx, key)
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
	return apperror.Wrap(apperror.CodeInternal, "job board file storage failed", err)
}

// validateFilter checks paging, trims the text filters and drops empty ones. search and location
// become escaped LIKE patterns, so a typed % or _ matches itself. A minimum salary and the salary order
// compare amounts, which only makes sense within one currency.
func validateFilter(filter domain.BoardFilter) (domain.BoardFilter, error) {
	if filter.PublishedFrom != nil && filter.PublishedTo != nil && !filter.PublishedFrom.Before(*filter.PublishedTo) {
		return domain.BoardFilter{}, apperror.New(apperror.CodeValidation, "invalid publication date window")
	}
	if filter.Limit < 1 || filter.Limit > 100 || filter.Offset < 0 {
		return domain.BoardFilter{}, apperror.New(apperror.CodeValidation, "invalid pagination parameters")
	}
	var err error
	if filter.Search, err = textFilter(filter.Search, "search", true); err != nil {
		return domain.BoardFilter{}, err
	}
	if filter.Location, err = textFilter(filter.Location, "location", true); err != nil {
		return domain.BoardFilter{}, err
	}
	if filter.EmploymentType, err = textFilter(filter.EmploymentType, "employment_type", false); err != nil {
		return domain.BoardFilter{}, err
	}
	if filter.SalaryCurrency, err = textFilter(filter.SalaryCurrency, "salary_currency", false); err != nil {
		return domain.BoardFilter{}, err
	}
	if currency := filter.SalaryCurrency; currency != nil && *currency != "USD" && *currency != "VND" {
		return domain.BoardFilter{}, apperror.New(apperror.CodeValidation, "salary_currency must be USD or VND")
	}
	if filter.SalaryCurrency == nil && (filter.MinSalary != nil || filter.Sort == "salary_desc") {
		return domain.BoardFilter{}, apperror.New(apperror.CodeValidation,
			"min_salary and sort=salary_desc need salary_currency (USD or VND): amounts of different currencies are not compared")
	}
	return filter, nil
}

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func textFilter(value *string, field string, pattern bool) (*string, error) {
	if value == nil {
		return nil, nil
	}
	if !utf8.ValidString(*value) || strings.ContainsRune(*value, 0) {
		return nil, apperror.New(apperror.CodeValidation, "invalid "+field)
	}
	trimmed := strings.TrimSpace(*value)
	if trimmed == "" {
		return nil, nil
	}
	if utf8.RuneCountInString(trimmed) > maxFilterLength {
		return nil, apperror.New(apperror.CodeValidation, fmt.Sprintf("%s must be at most %d characters", field, maxFilterLength))
	}
	if pattern {
		trimmed = likeEscaper.Replace(trimmed)
	}
	return &trimmed, nil
}

func (s *Service) Locations(ctx context.Context, id uuid.UUID, role, q string, limit int) ([]string, error) {
	var owner *uuid.UUID
	switch role {
	case "recruiter":
		owner = &id
	case candidateRole:
	default:
		return nil, apperror.New(apperror.CodeForbidden, "invalid location lookup role")
	}
	if limit < 1 || limit > 20 {
		return nil, apperror.New(apperror.CodeValidation, "invalid location query")
	}
	term, err := textFilter(&q, "q", false)
	if err != nil {
		return nil, err
	}
	if term == nil {
		return s.repository.Locations(ctx, owner, "", limit)
	}
	return s.repository.Locations(ctx, owner, *term, limit)
}
