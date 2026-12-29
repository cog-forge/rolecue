package repository

import (
	"context"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/jobboard/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// Repository reads open Job Postings for the Candidate job board. It never writes.
type Repository struct {
	db      DBTX
	queries *Queries
}

func NewRepository(db DBTX) *Repository {
	return &Repository{db: db, queries: New(db)}
}

func (r *Repository) ListOpen(ctx context.Context, filter domain.BoardFilter) ([]domain.BoardPosting, int64, error) {
	rows, err := r.queries.ListOpenPostings(ctx, ListOpenPostingsParams{
		PublishedFrom: timeArg(filter.PublishedFrom), PublishedTo: timeArg(filter.PublishedTo),
		Search: filter.Search, Location: filter.Location, EmploymentType: filter.EmploymentType,
		SeniorityLevel: filter.SeniorityLevel, SalaryCurrency: filter.SalaryCurrency, MinSalary: filter.MinSalary, Sort: filter.Sort,
		PageLimit: filter.Limit, PageOffset: filter.Offset,
	})
	if err != nil {
		return nil, 0, persistenceError(err)
	}
	total, err := r.queries.CountOpenPostings(ctx, CountOpenPostingsParams{
		PublishedFrom: timeArg(filter.PublishedFrom), PublishedTo: timeArg(filter.PublishedTo),
		Search: filter.Search, Location: filter.Location, EmploymentType: filter.EmploymentType,
		SeniorityLevel: filter.SeniorityLevel, SalaryCurrency: filter.SalaryCurrency, MinSalary: filter.MinSalary,
	})
	if err != nil {
		return nil, 0, persistenceError(err)
	}
	out := make([]domain.BoardPosting, 0, len(rows))
	for _, row := range rows {
		if row.TopSkills == nil {
			row.TopSkills = []string{}
		}
		out = append(out, domain.BoardPosting{
			ID: row.ID, Title: row.Title, CompanyName: row.CompanyName, Location: row.Location,
			EmploymentType: row.EmploymentType, SalaryMin: row.SalaryMin, SalaryMax: row.SalaryMax, SalaryCurrency: row.SalaryCurrency,
			SeniorityLevel: row.LevelName, CreatedAt: row.CreatedAt.Time, PublishedAt: timeValue(row.PublishedAt),
			TopSkills: row.TopSkills, RequiredSkillCount: row.RequiredSkillCount,
		})
	}
	return out, total, nil
}

func (r *Repository) GetOpen(ctx context.Context, candidateID, id uuid.UUID) (domain.BoardRecord, error) {
	row, err := r.queries.GetOpenPosting(ctx, GetOpenPostingParams{ID: id, CandidateID: candidateID})
	if err != nil {
		return domain.BoardRecord{}, persistenceError(err)
	}
	requirements, err := r.queries.ListPostingRequirements(ctx, row.JdID)
	if err != nil {
		return domain.BoardRecord{}, persistenceError(err)
	}
	record := domain.BoardRecord{StoredText: row.RawText, BoardPostingDetail: domain.BoardPostingDetail{
		BoardPosting: domain.BoardPosting{
			ID: row.ID, Title: row.Title, CompanyName: row.CompanyName, Location: row.Location,
			EmploymentType: row.EmploymentType, SalaryMin: row.SalaryMin, SalaryMax: row.SalaryMax, SalaryCurrency: row.SalaryCurrency,
			SeniorityLevel: row.LevelName, CreatedAt: row.CreatedAt.Time, PublishedAt: timeValue(row.PublishedAt),
		},
		CompanyWebsite: row.CompanyWebsite, PostedBy: nonEmpty(row.RecruiterName), InterviewDuration: row.InterviewDuration, InterviewWindowHours: row.InterviewWindowHours,
		AlreadyApplied: row.ApplicationID.Valid, Requirements: make([]domain.BoardRequirement, 0, len(requirements)),
	}}
	if row.ApplicationID.Valid {
		id := uuid.UUID(row.ApplicationID.Bytes)
		record.ApplicationID = &id
	}
	if row.ContentPath != nil {
		record.ContentPath = *row.ContentPath
	}
	// The detail carries the same skill preview as the list, taken from the requirements it already read.
	record.TopSkills = make([]string, 0, domain.MaxTopSkills)
	for _, req := range requirements {
		record.Requirements = append(record.Requirements, domain.BoardRequirement{Name: req.Name, Target: req.Target, Type: req.Type})
		if req.Type == "required" {
			record.RequiredSkillCount++
			if len(record.TopSkills) < domain.MaxTopSkills {
				record.TopSkills = append(record.TopSkills, req.Name)
			}
		}
	}
	return record, nil
}

// GetOpenShared returns an open posting without any candidate-specific application fields,
// safe to cache and share across all candidates.
func (r *Repository) GetOpenShared(ctx context.Context, id uuid.UUID) (domain.BoardRecord, error) {
	record, err := r.GetOpen(ctx, uuid.Nil, id)
	if err != nil {
		return domain.BoardRecord{}, err
	}
	record.AlreadyApplied = false
	record.ApplicationID = nil
	return record, nil
}

// GetCandidateApplicationID checks whether a candidate already applied to the given posting.
func (r *Repository) GetCandidateApplicationID(ctx context.Context, candidateID, postingID uuid.UUID) (*uuid.UUID, error) {
	var appID uuid.UUID
	err := r.db.QueryRow(ctx,
		`SELECT id FROM public.applications WHERE job_posting_id = $1 AND candidate_id = $2 LIMIT 1`,
		postingID, candidateID,
	).Scan(&appID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, persistenceError(err)
	}
	return &appID, nil
}

// persistenceError reports a missing or non-open posting as not found, with the same message either
// way, so the response never tells whether the posting exists.
func persistenceError(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.Wrap(apperror.CodeJobPostingNotFound, "job posting not found", err)
	}
	return apperror.Wrap(apperror.CodeInternal, "job board persistence failed", err)
}

func timeArg(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *value, Valid: true}
}
func timeValue(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	return &value.Time
}

// Locations scopes rows before counting spellings. Keep the public branch in sync
// with ListOpenPostings. NFD splits accents from letters except for stroked D.
func (r *Repository) Locations(ctx context.Context, owner *uuid.UUID, q string, limit int) ([]string, error) {
	rows, err := r.db.Query(ctx, `
WITH needle AS (
    SELECT translate(lower(regexp_replace(normalize($2::text, NFD), U&'[\0300-\036F]', '', 'g')), 'đĐ', 'dd') AS term
), spellings AS (
    SELECT btrim(jp.location) AS label, count(*) AS n
    FROM public.job_postings jp
    JOIN public.users u ON u.id = jp.recruiter_id
    JOIN public.job_descriptions jd ON jd.id = jp.jd_id
    LEFT JOIN public.levels l ON l.id = jd.level_id
    WHERE btrim(jp.location) <> ''
      AND (jp.recruiter_id = $1::uuid OR (
          jp.status = 'open' AND jp.interview_slot IS NOT NULL AND l.id IS NOT NULL
          AND NOT (u.is_locked IS TRUE AND (u.lock_expires_at IS NULL OR u.lock_expires_at > now()))
      ))
    GROUP BY 1
), folded AS (
    SELECT label, n,
           translate(lower(regexp_replace(normalize(label, NFD), U&'[\0300-\036F]', '', 'g')), 'đĐ', 'dd') AS key
    FROM spellings
)
SELECT (array_agg(label ORDER BY n DESC, label))[1]
FROM folded CROSS JOIN needle
WHERE strpos(key, term) > 0
GROUP BY key, term
ORDER BY starts_with(key, term) DESC, sum(n) DESC, key
LIMIT $3`, owner, q, limit)
	if err != nil {
		return nil, persistenceError(err)
	}
	defer rows.Close()
	result := []string{}
	for rows.Next() {
		var location string
		if err := rows.Scan(&location); err != nil {
			return nil, persistenceError(err)
		}
		result = append(result, location)
	}
	if err := rows.Err(); err != nil {
		return nil, persistenceError(err)
	}
	return result, nil
}

// nonEmpty turns a blank name into nil, so the API sends null instead of "".
func nonEmpty(value string) *string {
	if value == "" {
		return nil
	}
	return &value
}
