package qbank2

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Q is the query surface shared by the pool and a transaction.
type Q interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// DB is a Q that can start transactions (pgxpool.Pool).
type DB interface {
	Q
	Begin(ctx context.Context) (pgx.Tx, error)
}

type store struct{ db DB }

const workItemSelect = `
SELECT rq.id, rq.number, rq.source_type, rq.content, rq.expected_answer, rq.is_active, rq.status_key,
       rq.topic_id, qt.name, qt.path, rq.level_id, lv.name, rq.difficulty, rq.question_type,
       rq.rubric_id, r.name,
       (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = rq.owner_id)) AS rubric_usable,
       rq.answer_time_seconds, rq.follow_up_probes, rq.red_flags, rq.private_notes, rq.custom_fields,
       rq.import_count, rq.last_imported_at, rq.archived_at, rq.archive_reason, rq.archive_note,
       rq.created_at, rq.updated_at,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('id', bl.id, 'name', bl.name, 'slug', bl.slug, 'color', bl.color) ORDER BY bl.name)
                 FROM public.reusable_question_labels x JOIN public.bank_labels bl ON bl.id = x.label_id
                 WHERE x.question_id = rq.id), '[]'::jsonb) AS labels,
       (SELECT count(*) FROM public.core_questions cq WHERE cq.source_bank_question_id = rq.id)::bigint AS postings_using,
       %SORT%
FROM public.reusable_questions rq
LEFT JOIN public.question_topics qt ON qt.id = rq.topic_id AND (qt.owner_id IS NULL OR qt.owner_id = rq.owner_id)
LEFT JOIN public.levels lv ON lv.id = rq.level_id AND (lv.owner_id IS NULL OR lv.owner_id = rq.owner_id)
LEFT JOIN public.rubrics r ON r.id = rq.rubric_id`

func key(n int64) string { return fmt.Sprintf("QB-%d", n) }

func scanItem(row pgx.Row, withSort bool) (WorkItem, string, error) {
	var (
		w            WorkItem
		isActive     bool
		rubricUsable bool
		labelsJSON   []byte
		customJSON   []byte
		sortValue    string
	)
	dest := []any{&w.ID, &w.Number, &w.SourceType, &w.Content, &w.ExpectedAnswer, &isActive, &w.StatusKey,
		&w.TopicID, &w.TopicName, &w.TopicPath, &w.LevelID, &w.LevelName, &w.Difficulty, &w.QuestionType,
		&w.RubricID, &w.RubricName, &rubricUsable,
		&w.AnswerTimeSeconds, &w.FollowUpProbes, &w.RedFlags, &w.PrivateNotes, &customJSON,
		&w.ImportCount, &w.LastImportedAt, &w.ArchivedAt, &w.ArchiveReason, &w.ArchiveNote,
		&w.CreatedAt, &w.UpdatedAt, &labelsJSON, &w.PostingsUsing}
	if withSort {
		dest = append(dest, &sortValue)
	}
	if err := row.Scan(dest...); err != nil {
		return WorkItem{}, "", err
	}
	w.Key = key(w.Number)
	w.RubricNeedsUpdate = !rubricUsable
	w.AnswerMissing = !domain.ExpectedAnswerValid(w.ExpectedAnswer)
	ready := isActive && rubricUsable && !w.AnswerMissing
	w.ReadyForImport = ready
	switch {
	case !isActive:
		w.Status = StatusArchived
	case w.StatusKey != nil:
		w.Status = *w.StatusKey
	case ready:
		w.Status = StatusReady
	default:
		w.Status = StatusDraft
	}
	w.NeedsAttention = isActive && !ready && (w.RubricID != nil && !rubricUsable || w.ExpectedAnswer != nil && w.AnswerMissing)
	w.Labels = []LabelRef{}
	_ = json.Unmarshal(labelsJSON, &w.Labels)
	w.CustomFields = map[string]any{}
	_ = json.Unmarshal(customJSON, &w.CustomFields)
	if w.FollowUpProbes == nil {
		w.FollowUpProbes = []string{}
	}
	if w.RedFlags == nil {
		w.RedFlags = []string{}
	}
	return w, sortValue, nil
}

func (s *store) queryItems(ctx context.Context, sql string, args []any) ([]WorkItem, []string, error) {
	rows, err := s.db.Query(ctx, strings.Replace(sql, "%SORT%", sortSelect(sql), 1), args...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var items []WorkItem
	var sortVals []string
	for rows.Next() {
		w, sv, err := scanItem(rows, true)
		if err != nil {
			return nil, nil, err
		}
		items = append(items, w)
		sortVals = append(sortVals, sv)
	}
	return items, sortVals, rows.Err()
}

// sortSelect picks the text form of the active sort column for the keyset cursor.
func sortSelect(sql string) string {
	switch {
	case strings.Contains(sql, "ORDER BY rq.created_at"):
		return "to_char(rq.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')"
	case strings.Contains(sql, "ORDER BY rq.number"):
		return "rq.number::text"
	case strings.Contains(sql, "ORDER BY rq.import_count"):
		return "rq.import_count::text"
	default:
		return "to_char(rq.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')"
	}
}

// getByRef loads one question by UUID or key (QB-42) inside the owner scope.
func (s *store) getByRef(ctx context.Context, q Q, ownerID uuid.UUID, ref string) (WorkItem, error) {
	var cond string
	var arg any
	if id, err := uuid.Parse(ref); err == nil {
		cond, arg = "rq.id = $2", id
	} else if m := keyTextRe.FindStringSubmatch(ref); m != nil {
		var n int64
		_, _ = fmt.Sscan(m[1], &n)
		cond, arg = "rq.number = $2", n
	} else {
		return WorkItem{}, apperror.New(apperror.CodeReusableQuestionNotFound, "question not found")
	}
	sql := strings.Replace(workItemSelect, "%SORT%", "''::text", 1) + " WHERE rq.owner_id = $1 AND " + cond
	w, _, err := scanItem(q.QueryRow(ctx, sql, ownerID, arg), true)
	if errors.Is(err, pgx.ErrNoRows) {
		return WorkItem{}, apperror.New(apperror.CodeReusableQuestionNotFound, "question not found")
	}
	return w, err
}

func (s *store) count(ctx context.Context, sql string, args []any) (int64, error) {
	var n int64
	err := s.db.QueryRow(ctx, sql, args...).Scan(&n)
	return n, err
}

// effectiveStatusSQL is the status a question shows: archived, the custom status chosen on purpose, ready or draft.
const effectiveStatusSQL = `(CASE WHEN NOT rq.is_active THEN 'archived' WHEN rq.status_key IS NOT NULL THEN rq.status_key WHEN ` + readySQL + ` THEN 'ready' ELSE 'draft' END)`

// statusCounts feeds the tab badges: one count per status (system and custom) plus "active" (everything not archived).
func (s *store) statusCounts(ctx context.Context, ownerID uuid.UUID) (map[string]int64, error) {
	rows, err := s.db.Query(ctx, `
		SELECT `+effectiveStatusSQL+` AS st, count(*)
		FROM public.reusable_questions rq LEFT JOIN public.rubrics r ON r.id = rq.rubric_id
		WHERE rq.owner_id = $1 GROUP BY 1`, ownerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int64{StatusReady: 0, StatusDraft: 0, StatusArchived: 0}
	for rows.Next() {
		var k string
		var n int64
		if err := rows.Scan(&k, &n); err != nil {
			return nil, err
		}
		out[k] = n
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var active int64
	for k, n := range out {
		if k != StatusArchived {
			active += n
		}
	}
	out["active"] = active
	return out, nil
}

// facet returns option values with counts under the already-built WHERE.
func (s *store) facet(ctx context.Context, ownerID uuid.UUID, f *field, where whereClause, search string) ([]FieldOption, []int64, error) {
	base := "FROM public.reusable_questions rq LEFT JOIN public.rubrics r ON r.id = rq.rubric_id WHERE " + where.sql
	args := append([]any{}, where.args...)
	like := func() string {
		args = append(args, "%"+strings.ReplaceAll(strings.ReplaceAll(strings.ReplaceAll(search, `\`, `\\`), "%", `\%`), "_", `\_`)+"%")
		return fmt.Sprintf("$%d", len(args))
	}
	var sql string
	switch f.desc.Key {
	case "status":
		sql = `SELECT ` + effectiveStatusSQL + `, ` + effectiveStatusSQL + `, count(*) ` + base + ` GROUP BY 1`
	case "labels":
		sql = `WITH matched AS (SELECT rq.id ` + base + `)
			SELECT l.id::text, l.name, COALESCE(c.n, 0) FROM public.bank_labels l
			LEFT JOIN (SELECT x.label_id, count(*) AS n FROM public.reusable_question_labels x JOIN matched m ON m.id = x.question_id GROUP BY x.label_id) c ON c.label_id = l.id
			WHERE (l.owner_id = $1 OR l.owner_id IS NULL) AND l.archived_at IS NULL AND l.name ILIKE ` + like() + `
			ORDER BY COALESCE(c.n,0) DESC, l.name LIMIT 100`
	case "difficulty", "question_type", "source":
		col := map[string]string{"difficulty": "rq.difficulty", "question_type": "rq.question_type", "source": "rq.source_type"}[f.desc.Key]
		sql = `SELECT ` + col + `, ` + col + `, count(*) ` + base + ` AND ` + col + ` IS NOT NULL GROUP BY ` + col + ` ORDER BY count(*) DESC`
	case "level":
		sql = `SELECT rq.level_id::text, rq.level_id::text, count(*) ` + base + ` AND rq.level_id IS NOT NULL GROUP BY rq.level_id`
	case "topic":
		// The whole tree is listed in path order so the picker can draw it: every topic that holds a matching
		// question, plus the ancestors that lead to one. The label carries the depth ("2:Go") for the tree.
		sql = `WITH matched AS (SELECT rq.topic_id ` + base + `),
			cnt AS (SELECT topic_id, count(*) AS n FROM matched WHERE topic_id IS NOT NULL GROUP BY topic_id),
			visible AS (SELECT t.* FROM public.question_topics t WHERE t.owner_id = $1 OR t.owner_id IS NULL)
			SELECT t.id::text, t.depth::text || ':' || t.name, COALESCE(c.n, 0)
			FROM visible t LEFT JOIN cnt c ON c.topic_id = t.id
			WHERE (c.n > 0 OR EXISTS (SELECT 1 FROM visible d JOIN cnt c2 ON c2.topic_id = d.id WHERE d.path LIKE t.path || '/%'))
			  AND t.name ILIKE ` + like() + `
			ORDER BY t.path LIMIT 300`
	case "scoring_guide":
		sql = `WITH matched AS (SELECT rq.rubric_id ` + base + `)
			SELECT g.id::text, g.name, count(*) FROM matched m JOIN public.rubrics g ON g.id = m.rubric_id
			WHERE g.name ILIKE ` + like() + ` GROUP BY g.id, g.name ORDER BY count(*) DESC, g.name LIMIT 100`
	default:
		if !strings.HasPrefix(f.desc.Key, "cf.") || (f.desc.Type != "select" && f.desc.Type != "multi_select") {
			return nil, nil, filterErr("field " + f.desc.Key + " has no option list")
		}
		args = append(args, strings.TrimPrefix(f.desc.Key, "cf."))
		k := fmt.Sprintf("$%d", len(args))
		if f.desc.Type == "select" {
			sql = `SELECT rq.custom_fields ->> ` + k + `, rq.custom_fields ->> ` + k + `, count(*) ` + base + ` AND rq.custom_fields ? ` + k + ` GROUP BY 1 ORDER BY 3 DESC`
		} else {
			sql = `SELECT o, o, count(*) ` + base + ` AND rq.custom_fields ? ` + k + `, LATERAL jsonb_array_elements_text(rq.custom_fields -> ` + k + `) AS o GROUP BY o ORDER BY 3 DESC`
			sql = `SELECT o.v, o.v, count(*) FROM public.reusable_questions rq LEFT JOIN public.rubrics r ON r.id = rq.rubric_id,
				LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(rq.custom_fields -> ` + k + `) = 'array' THEN rq.custom_fields -> ` + k + ` ELSE '[]'::jsonb END) AS o(v)
				WHERE ` + where.sql + ` GROUP BY o.v ORDER BY 3 DESC`
		}
	}
	rows, err := s.db.Query(ctx, sql, args...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var opts []FieldOption
	var counts []int64
	for rows.Next() {
		var id, label string
		var n int64
		if err := rows.Scan(&id, &label, &n); err != nil {
			return nil, nil, err
		}
		o := FieldOption{ID: id, Label: label}
		if f.desc.Key == "topic" {
			if d, name, ok := strings.Cut(label, ":"); ok {
				o.Depth, _ = strconv.Atoi(d)
				o.Label = name
			}
		}
		opts = append(opts, o)
		counts = append(counts, n)
	}
	// Custom select options keep their configured labels and colours; unused options stay listed with 0.
	if strings.HasPrefix(f.desc.Key, "cf.") {
		seen := map[string]int64{}
		for i, o := range opts {
			seen[o.ID] = counts[i]
		}
		opts, counts = nil, nil
		for _, o := range f.desc.Options {
			if search != "" && !strings.Contains(strings.ToLower(o.Label), strings.ToLower(search)) {
				continue
			}
			opts = append(opts, o)
			counts = append(counts, seen[o.ID])
		}
	}
	if f.desc.Key == "source" {
		for i, o := range opts {
			for _, known := range f.desc.Options {
				if known.ID == o.ID {
					opts[i].Label = known.Label
				}
			}
		}
	}
	return opts, counts, rows.Err()
}

// ---- labels ----

func (s *store) listLabels(ctx context.Context, ownerID uuid.UUID, includeArchived bool) ([]Label, error) {
	rows, err := s.db.Query(ctx, `
		SELECT l.id, l.name, l.slug, l.color, l.description, l.owner_id IS NULL, l.archived_at,
		       (SELECT count(*) FROM public.reusable_question_labels x JOIN public.reusable_questions rq ON rq.id = x.question_id
		         WHERE x.label_id = l.id AND rq.owner_id = $1 AND rq.is_active)::bigint
		FROM public.bank_labels l
		WHERE (l.owner_id = $1 OR l.owner_id IS NULL) AND ($2 OR l.archived_at IS NULL)
		ORDER BY l.owner_id IS NOT NULL DESC, l.created_at DESC, l.name`, ownerID, includeArchived)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Label{}
	for rows.Next() {
		var l Label
		if err := rows.Scan(&l.ID, &l.Name, &l.Slug, &l.Color, &l.Description, &l.System, &l.ArchivedAt, &l.UsageCount); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// ---- custom field definitions ----

func (s *store) listFieldDefs(ctx context.Context, ownerID uuid.UUID, includeArchived bool) ([]FieldDefinition, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, key, name, type, options, required, owner_id IS NULL, archived_at, position
		FROM public.bank_field_definitions
		WHERE (owner_id = $1 OR owner_id IS NULL) AND ($2 OR archived_at IS NULL)
		ORDER BY owner_id IS NULL DESC, position, name`, ownerID, includeArchived)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FieldDefinition{}
	for rows.Next() {
		var d FieldDefinition
		var raw []byte
		if err := rows.Scan(&d.ID, &d.Key, &d.Name, &d.Type, &raw, &d.Required, &d.System, &d.ArchivedAt, &d.Position); err != nil {
			return nil, err
		}
		d.Options = []FieldOption{}
		_ = json.Unmarshal(raw, &d.Options)
		out = append(out, d)
	}
	return out, rows.Err()
}

// ---- pinned fields (stored per user in user_configs.feature_flags) ----

func (s *store) pinnedFields(ctx context.Context, ownerID uuid.UUID) (map[string]bool, error) {
	var raw []byte
	err := s.db.QueryRow(ctx, `SELECT feature_flags -> 'bank_pinned_fields' FROM public.user_configs WHERE user_id = $1`, ownerID).Scan(&raw)
	pinned := map[string]bool{}
	if errors.Is(err, pgx.ErrNoRows) || raw == nil {
		for _, k := range []string{"status", "labels", "difficulty"} {
			pinned[k] = true
		}
		return pinned, nil
	}
	if err != nil {
		return nil, err
	}
	var keys []string
	_ = json.Unmarshal(raw, &keys)
	for _, k := range keys {
		pinned[k] = true
	}
	return pinned, nil
}

func (s *store) setPinnedFields(ctx context.Context, ownerID uuid.UUID, keys []string) error {
	raw, _ := json.Marshal(keys)
	_, err := s.db.Exec(ctx, `
		INSERT INTO public.user_configs (user_id, feature_flags) VALUES ($1, jsonb_build_object('bank_pinned_fields', $2::jsonb))
		ON CONFLICT (user_id) DO UPDATE
		SET feature_flags = jsonb_set(COALESCE(public.user_configs.feature_flags, '{}'::jsonb), '{bank_pinned_fields}', $2::jsonb)`,
		ownerID, raw)
	return err
}

// ---- history ----

func (s *store) events(ctx context.Context, ownerID, id uuid.UUID, limit int) ([]Event, error) {
	rows, err := s.db.Query(ctx, `
		SELECT e.id, e.type, e.field, e.old_value, e.new_value, e.created_at
		FROM public.reusable_question_events e
		WHERE e.question_id = $1 AND e.owner_id = $2 ORDER BY e.id DESC LIMIT $3`, id, ownerID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Event{}
	for rows.Next() {
		var e Event
		var oldRaw, newRaw []byte
		if err := rows.Scan(&e.ID, &e.Type, &e.Field, &oldRaw, &newRaw, &e.CreatedAt); err != nil {
			return nil, err
		}
		e.OldValue, e.NewValue = jsonOrNil(oldRaw), jsonOrNil(newRaw)
		if e.Field != nil && *e.Field == "private_notes" {
			e.OldValue, e.NewValue = nil, nil
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func jsonOrNil(raw []byte) any {
	if raw == nil {
		return nil
	}
	var v any
	if json.Unmarshal(raw, &v) != nil {
		return nil
	}
	return v
}

func (s *store) versions(ctx context.Context, ownerID, id uuid.UUID) ([]Version, error) {
	rows, err := s.db.Query(ctx, `
		SELECT v.version, v.content, v.expected_answer, v.rubric_id::text, v.created_at
		FROM public.reusable_question_versions v
		JOIN public.reusable_questions rq ON rq.id = v.question_id
		WHERE v.question_id = $1 AND rq.owner_id = $2 ORDER BY v.version DESC`, id, ownerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Version{}
	for rows.Next() {
		var v Version
		if err := rows.Scan(&v.Version, &v.Content, &v.ExpectedAnswer, &v.RubricID, &v.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// ---- links ----

func (s *store) links(ctx context.Context, ownerID, id uuid.UUID) ([]Link, error) {
	rows, err := s.db.Query(ctx, `
		SELECT lk.id, lk.type, CASE WHEN lk.from_id = $1 THEN 'outgoing' ELSE 'incoming' END, lk.created_at,
		       o.id, o.number, o.content, o.is_active
		FROM public.reusable_question_links lk
		JOIN public.reusable_questions o ON o.id = CASE WHEN lk.from_id = $1 THEN lk.to_id ELSE lk.from_id END
		WHERE lk.owner_id = $2 AND (lk.from_id = $1 OR lk.to_id = $1)
		ORDER BY lk.created_at DESC`, id, ownerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Link{}
	for rows.Next() {
		var l Link
		var n int64
		var active bool
		if err := rows.Scan(&l.ID, &l.Type, &l.Direction, &l.CreatedAt, &l.Other.ID, &n, &l.Other.Content, &active); err != nil {
			return nil, err
		}
		l.Other.Key = key(n)
		l.Other.Status = StatusReady
		if !active {
			l.Other.Status = StatusArchived
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// ---- saved filters ----

func (s *store) savedFilters(ctx context.Context, ownerID uuid.UUID) ([]SavedFilter, error) {
	rows, err := s.db.Query(ctx, `SELECT id, name, filter, sort, columns, is_starred, created_at, updated_at
		FROM public.bank_saved_filters WHERE owner_id = $1 ORDER BY is_starred DESC, name`, ownerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SavedFilter{}
	for rows.Next() {
		var f SavedFilter
		var fl, so, co []byte
		if err := rows.Scan(&f.ID, &f.Name, &fl, &so, &co, &f.IsStarred, &f.CreatedAt, &f.UpdatedAt); err != nil {
			return nil, err
		}
		f.Filter, f.Sort, f.Columns = jsonOrNil(fl), jsonOrNil(so), jsonOrNil(co)
		out = append(out, f)
	}
	return out, rows.Err()
}

func lockOwner(ctx context.Context, tx pgx.Tx, ownerID uuid.UUID) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`, "reusable_qbank:"+ownerID.String())
	return err
}

func nowUTC() time.Time { return time.Now().UTC() }

// Performance is read-only interview statistics for one bank question (spec WS-1B). It aggregates the owner's own
// postings that were created from this question; it never exposes a candidate, answer or transcript.
type Performance struct {
	TimesAsked int64    `json:"times_asked"`
	Postings   int64    `json:"postings"`
	AvgScore   *float64 `json:"avg_score"`
	// SkipRate is the share of asked questions that ended without a score (0 to 1); null when never asked.
	SkipRate *float64 `json:"skip_rate"`
}

func (s *store) performance(ctx context.Context, ownerID, id uuid.UUID) (Performance, error) {
	var p Performance
	err := s.db.QueryRow(ctx, `
		SELECT count(iq.interview_id) FILTER (WHERE iq.asked_at IS NOT NULL),
		       count(DISTINCT cq.jd_id),
		       avg(iq.score) FILTER (WHERE iq.asked_at IS NOT NULL),
		       CASE WHEN count(iq.interview_id) FILTER (WHERE iq.asked_at IS NOT NULL) = 0 THEN NULL
		            ELSE (count(iq.interview_id) FILTER (WHERE iq.asked_at IS NOT NULL AND iq.score IS NULL))::float8
		                 / (count(iq.interview_id) FILTER (WHERE iq.asked_at IS NOT NULL)) END
		FROM public.core_questions cq
		JOIN public.job_postings jp ON jp.jd_id = cq.jd_id AND jp.recruiter_id = $2
		LEFT JOIN public.interview_questions iq ON iq.core_question_id = cq.id
		WHERE cq.source_bank_question_id = $1`, id, ownerID).Scan(&p.TimesAsked, &p.Postings, &p.AvgScore, &p.SkipRate)
	return p, err
}
