package qbank2

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// KeyMaxCustomOptions is the entitlement that caps the custom values of one list.
const KeyMaxCustomOptions = "qbank.max_custom_options"

// reservedOptionKeys can never become the key of a custom value: they mean something in counts or in the API.
var reservedOptionKeys = map[string]struct{}{"active": {}, "all": {}, "none": {}, "auto": {}, "null": {}}

// customPalette is the rotation a new custom value takes its colour from when the user picks none.
var customPalette = []string{"#2563eb", "#0d9488", "#7c3aed", "#db2777", "#d97706", "#4f46e5", "#16a34a", "#dc2626"}

// OptionInput is the body of "add a value".
type OptionInput struct {
	Name        string
	Color       string
	Description *string
}

// OptionPatch is the body of "edit a value". A nil pointer leaves the field unchanged.
type OptionPatch struct {
	Name           *string
	Color          *string // "" restores the default colour
	Description    *string
	SetDescription bool
	Hidden         *bool
}

func optionNotFound() error {
	return apperror.New(apperror.CodeReusableQuestionNotFound, "option not found")
}

func (s *Service) loadOptionSets(ctx context.Context, q Q, owner uuid.UUID) (OptionSets, error) {
	rows, err := q.Query(ctx, `SELECT kind, key, is_custom, name, color, description, position, hidden
		FROM public.bank_options WHERE owner_id = $1`, owner)
	if err != nil {
		return nil, err
	}
	byKind := map[string][]optionRow{}
	for rows.Next() {
		var kind string
		var r optionRow
		if err := rows.Scan(&kind, &r.Key, &r.IsCustom, &r.Name, &r.Color, &r.Description, &r.Position, &r.Hidden); err != nil {
			rows.Close()
			return nil, err
		}
		byKind[kind] = append(byKind[kind], r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	lrows, err := q.Query(ctx, `SELECT id::text, name FROM public.levels WHERE owner_id IS NULL ORDER BY name`)
	if err != nil {
		return nil, err
	}
	var levels []sysOption
	for lrows.Next() {
		var so sysOption
		if err := lrows.Scan(&so.Key, &so.Name); err != nil {
			lrows.Close()
			return nil, err
		}
		so.Color = seniorityColors[strings.ToLower(so.Name)]
		levels = append(levels, so)
	}
	lrows.Close()
	if err := lrows.Err(); err != nil {
		return nil, err
	}

	sets := OptionSets{}
	for _, kind := range OptionKinds {
		sys := systemOptions[kind]
		if kind == KindSeniority {
			sys = levels
		}
		sets[kind] = mergeOptions(kind, sys, byKind[kind])
	}
	return sets, nil
}

// usage counts how many of the owner's questions hold each value of a list.
func (s *Service) optionUsage(ctx context.Context, owner uuid.UUID, kind string) (map[string]int64, error) {
	var sql string
	switch kind {
	case KindDifficulty:
		sql = `SELECT difficulty, count(*) FROM public.reusable_questions WHERE owner_id = $1 AND difficulty IS NOT NULL GROUP BY 1`
	case KindQuestionType:
		sql = `SELECT question_type, count(*) FROM public.reusable_questions WHERE owner_id = $1 AND question_type IS NOT NULL GROUP BY 1`
	case KindSeniority:
		sql = `SELECT level_id::text, count(*) FROM public.reusable_questions WHERE owner_id = $1 AND level_id IS NOT NULL GROUP BY 1`
	case KindArchiveReason:
		sql = `SELECT archive_reason, count(*) FROM public.reusable_questions WHERE owner_id = $1 AND NOT is_active AND archive_reason IS NOT NULL GROUP BY 1`
	case KindStatus:
		counts, err := s.store.statusCounts(ctx, owner)
		if err != nil {
			return nil, err
		}
		delete(counts, "active")
		return counts, nil
	default:
		return nil, invalid("unknown option list")
	}
	rows, err := s.pool.Query(ctx, sql, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int64{}
	for rows.Next() {
		var k string
		var n int64
		if err := rows.Scan(&k, &n); err != nil {
			return nil, err
		}
		out[k] = n
	}
	return out, rows.Err()
}

// ListOptionSets returns every vocabulary of the account with usage counts.
func (s *Service) ListOptionSets(ctx context.Context, owner uuid.UUID, role string) (OptionSets, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	load := func(loadCtx context.Context) (OptionSets, error) {
		sets, err := s.loadOptionSets(loadCtx, s.pool, owner)
		if err != nil {
			return nil, err
		}
		for kind, list := range sets {
			usage, err := s.optionUsage(loadCtx, owner, kind)
			if err != nil {
				return nil, err
			}
			for i := range list {
				list[i].Usage = usage[list[i].Key]
			}
		}
		return sets, nil
	}
	if s.cache == nil {
		return load(ctx)
	}
	key := fmt.Sprintf("qb2:optsets:%s:o%d:g%d",
		owner.String(),
		s.cache.Epoch(cache.NSQBankOwner(owner)),
		s.cache.Epoch(cache.NSQBankGlobal()),
	)
	sets, err := cache.GetOrLoad(ctx, s.cache, key, 120*time.Second, load)
	if err != nil || sets == nil {
		return sets, err
	}
	out := make(OptionSets, len(sets))
	for kind, list := range sets {
		copied := make([]Option, len(list))
		copy(copied, list)
		out[kind] = copied
	}
	return out, nil
}

// Allowed reports which keys of a list the account may store on a question. Hidden system values stay valid:
// hiding only removes them from pickers, and the AI classifier still answers with system values.
func (s *Service) Allowed(ctx context.Context, owner uuid.UUID, kind string) (func(string) bool, error) {
	sets, err := s.loadOptionSets(ctx, s.pool, owner)
	if err != nil {
		return nil, err
	}
	keys := keysOf(sets[kind], true)
	return func(k string) bool { _, ok := keys[k]; return ok }, nil
}

func findOption(list []Option, key string) (Option, bool) {
	for _, o := range list {
		if o.Key == key {
			return o, true
		}
	}
	return Option{}, false
}

func mapOptionErr(err error) error {
	if isUniqueViolation(err) {
		return duplicateName()
	}
	return err
}

// CreateOption adds a custom value to a list.
func (s *Service) CreateOption(ctx context.Context, owner uuid.UUID, role, kind string, in OptionInput) (Option, error) {
	if err := requireRecruiter(role); err != nil {
		return Option{}, err
	}
	if !validKind(kind) {
		return Option{}, invalid("unknown option list")
	}
	name, err := cleanOptionName(in.Name)
	if err != nil {
		return Option{}, err
	}
	color, err := normalizeOptionColor(in.Color)
	if err != nil {
		return Option{}, err
	}
	desc, err := cleanOptionDescription(in.Description)
	if err != nil {
		return Option{}, err
	}
	var created Option
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := lockOwner(ctx, tx, owner); err != nil {
			return err
		}
		sets, err := s.loadOptionSets(ctx, tx, owner)
		if err != nil {
			return err
		}
		list := sets[kind]
		if len(list) >= maxOptionsPerKind {
			return invalid("a list holds at most 60 values")
		}
		if nameTaken(list, name, "") {
			return duplicateName()
		}
		var custom int64
		maxPos := -10
		for _, o := range list {
			if !o.System {
				custom++
			}
			if o.Position > maxPos {
				maxPos = o.Position
			}
		}
		if err := s.Ents.Require(ctx, owner, KeyMaxCustomOptions, custom); err != nil {
			return err
		}
		if color == "" {
			color = customPalette[int(custom)%len(customPalette)]
		}

		key := ""
		if kind == KindSeniority {
			var id uuid.UUID
			if err := tx.QueryRow(ctx, `INSERT INTO public.levels (name, owner_id) VALUES ($1, $2) RETURNING id`, name, owner).Scan(&id); err != nil {
				return mapOptionErr(err)
			}
			key = id.String()
		} else {
			taken := keysOf(list, true)
			for k := range reservedOptionKeys {
				taken[k] = struct{}{}
			}
			key = uniqueKey(slugKey(name), taken)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO public.bank_options (owner_id, kind, key, is_custom, name, color, description, position)
			VALUES ($1, $2, $3, true, $4, $5, $6, $7)`, owner, kind, key, name, color, desc, maxPos+10); err != nil {
			return mapOptionErr(err)
		}
		created = Option{Kind: kind, Key: key, Name: name, DefaultName: name, Color: color, DefaultColor: color,
			Description: desc, Position: maxPos + 10}
		return nil
	})
	if err == nil {
		s.bumpOwner(owner, false)
	}
	return created, err
}

// UpdateOption renames, recolours, describes or hides a value. A system value keeps its key; only what the
// account sees changes.
func (s *Service) UpdateOption(ctx context.Context, owner uuid.UUID, role, kind, key string, in OptionPatch) (Option, error) {
	if err := requireRecruiter(role); err != nil {
		return Option{}, err
	}
	if !validKind(kind) {
		return Option{}, invalid("unknown option list")
	}
	if in.Name == nil && in.Color == nil && !in.SetDescription && in.Hidden == nil {
		return Option{}, invalid("at least one field must be provided")
	}
	var out Option
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := lockOwner(ctx, tx, owner); err != nil {
			return err
		}
		sets, err := s.loadOptionSets(ctx, tx, owner)
		if err != nil {
			return err
		}
		cur, ok := findOption(sets[kind], key)
		if !ok {
			return optionNotFound()
		}
		next := cur
		if in.Name != nil {
			n, err := cleanOptionName(*in.Name)
			if err != nil {
				return err
			}
			if nameTaken(sets[kind], n, key) {
				return duplicateName()
			}
			next.Name = n
		}
		if in.Color != nil {
			c, err := normalizeOptionColor(*in.Color)
			if err != nil {
				return err
			}
			if c == "" {
				c = cur.DefaultColor
			}
			next.Color = c
		}
		if in.SetDescription {
			d, err := cleanOptionDescription(in.Description)
			if err != nil {
				return err
			}
			next.Description = d
		}
		if in.Hidden != nil {
			if *in.Hidden && !canHide(kind) {
				return invalid("a status cannot be hidden; delete a custom status instead")
			}
			next.Hidden = *in.Hidden
		}

		storedColor := next.Color
		if cur.System && storedColor == cur.DefaultColor {
			storedColor = ""
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO public.bank_options (owner_id, kind, key, is_custom, name, color, description, position, hidden)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			ON CONFLICT (owner_id, kind, key) DO UPDATE
			SET name = EXCLUDED.name, color = EXCLUDED.color, description = EXCLUDED.description,
			    hidden = EXCLUDED.hidden, updated_at = now()`,
			owner, kind, key, !cur.System, next.Name, storedColor, next.Description, next.Position, next.Hidden); err != nil {
			return mapOptionErr(err)
		}
		if kind == KindSeniority && !cur.System && next.Name != cur.Name {
			if _, err := tx.Exec(ctx, `UPDATE public.levels SET name = $3 WHERE id = $1::uuid AND owner_id = $2`, key, owner, next.Name); err != nil {
				return mapOptionErr(err)
			}
		}
		next.Customized = cur.System && (next.Name != cur.DefaultName || next.Color != cur.DefaultColor ||
			(next.Description != nil && *next.Description != "") || next.Hidden)
		out = next
		return nil
	})
	if err == nil {
		s.bumpOwner(owner, false)
	}
	return out, err
}

// ResetOption removes the account's overrides of a system value (name, colour, description, hidden, position).
func (s *Service) ResetOption(ctx context.Context, owner uuid.UUID, role, kind, key string) (Option, error) {
	if err := requireRecruiter(role); err != nil {
		return Option{}, err
	}
	if !validKind(kind) {
		return Option{}, invalid("unknown option list")
	}
	var out Option
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := lockOwner(ctx, tx, owner); err != nil {
			return err
		}
		sets, err := s.loadOptionSets(ctx, tx, owner)
		if err != nil {
			return err
		}
		cur, ok := findOption(sets[kind], key)
		if !ok {
			return optionNotFound()
		}
		if !cur.System {
			return invalid("only built-in values can be reset; edit or delete a custom value")
		}
		if _, err := tx.Exec(ctx, `DELETE FROM public.bank_options WHERE owner_id = $1 AND kind = $2 AND key = $3 AND NOT is_custom`, owner, kind, key); err != nil {
			return err
		}
		sets, err = s.loadOptionSets(ctx, tx, owner)
		if err != nil {
			return err
		}
		out, _ = findOption(sets[kind], key)
		return nil
	})
	if err == nil {
		s.bumpOwner(owner, false)
	}
	return out, err
}

// ReorderOptions stores a new order for one list.
func (s *Service) ReorderOptions(ctx context.Context, owner uuid.UUID, role, kind string, keys []string) ([]Option, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	if !validKind(kind) {
		return nil, invalid("unknown option list")
	}
	var out []Option
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := lockOwner(ctx, tx, owner); err != nil {
			return err
		}
		sets, err := s.loadOptionSets(ctx, tx, owner)
		if err != nil {
			return err
		}
		order, err := planReorder(sets[kind], keys)
		if err != nil {
			return err
		}
		for i, k := range order {
			cur, _ := findOption(sets[kind], k)
			storedColor := cur.Color
			if cur.System && storedColor == cur.DefaultColor {
				storedColor = ""
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO public.bank_options (owner_id, kind, key, is_custom, name, color, description, position, hidden)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
				ON CONFLICT (owner_id, kind, key) DO UPDATE SET position = EXCLUDED.position, updated_at = now()`,
				owner, kind, k, !cur.System, cur.Name, storedColor, cur.Description, i*10, cur.Hidden); err != nil {
				return err
			}
		}
		sets, err = s.loadOptionSets(ctx, tx, owner)
		out = sets[kind]
		return err
	})
	if err == nil {
		s.bumpOwner(owner, false)
	}
	return out, err
}

// DeleteOption removes a custom value. Questions that held it move to replaceWith, or lose the value when it is
// nil. It returns how many questions changed.
func (s *Service) DeleteOption(ctx context.Context, owner uuid.UUID, role, kind, key string, replaceWith *string) (int64, error) {
	if err := requireRecruiter(role); err != nil {
		return 0, err
	}
	if !validKind(kind) {
		return 0, invalid("unknown option list")
	}
	var moved int64
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := lockOwner(ctx, tx, owner); err != nil {
			return err
		}
		sets, err := s.loadOptionSets(ctx, tx, owner)
		if err != nil {
			return err
		}
		cur, ok := findOption(sets[kind], key)
		if !ok {
			return optionNotFound()
		}
		if cur.System {
			return invalid("built-in values cannot be deleted; hide them instead")
		}
		if err := checkReplacement(kind, key, replaceWith, sets[kind]); err != nil {
			return err
		}
		var repl *string
		if replaceWith != nil && *replaceWith != "" {
			repl = replaceWith
		}

		var col, guard string
		switch kind {
		case KindDifficulty:
			col = "difficulty"
		case KindQuestionType:
			col = "question_type"
		case KindStatus:
			col = "status_key"
		case KindArchiveReason:
			col, guard = "archive_reason", " AND NOT is_active"
		case KindSeniority:
			col = "level_id"
		}
		cast := ""
		if kind == KindSeniority {
			cast = "::uuid"
		}
		tag, err := tx.Exec(ctx, `UPDATE public.reusable_questions SET `+col+` = $3`+cast+`, updated_at = now()
			WHERE owner_id = $1 AND `+col+`::text = $2`+guard, owner, key, repl)
		if err != nil {
			return err
		}
		moved = tag.RowsAffected()
		if kind == KindSeniority {
			if _, err := tx.Exec(ctx, `DELETE FROM public.levels WHERE id = $1::uuid AND owner_id = $2`, key, owner); err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, `DELETE FROM public.bank_options WHERE owner_id = $1 AND kind = $2 AND key = $3`, owner, kind, key)
		return err
	})
	if err == nil {
		s.bumpOwner(owner, false)
	}
	return moved, err
}

// statusKeyValid checks a status the caller wants to store on a question: a custom status of the account.
func (s *Service) statusKeyValid(ctx context.Context, owner uuid.UUID, key string) error {
	sets, err := s.loadOptionSets(ctx, s.pool, owner)
	if err != nil {
		return err
	}
	o, ok := findOption(sets[KindStatus], key)
	if !ok || o.System {
		return invalid("unknown status")
	}
	return nil
}

var _ = errors.New

// ClassifyChoices lists the difficulty levels and question types the AI may assign for this account: the
// visible built-in values plus the ones the recruiter added, with their descriptions as the meaning.
func (s *Service) ClassifyChoices(ctx context.Context, owner uuid.UUID) (ai.ClassifyOptions, error) {
	sets, err := s.loadOptionSets(ctx, s.pool, owner)
	if err != nil {
		return ai.ClassifyOptions{}, err
	}
	pick := func(kind string) []ai.ClassifyChoice {
		var out []ai.ClassifyChoice
		for _, o := range sets[kind] {
			if o.Hidden {
				continue
			}
			c := ai.ClassifyChoice{Key: o.Key, Name: o.Name}
			if o.Description != nil {
				c.Description = *o.Description
			}
			out = append(out, c)
		}
		return out
	}
	return ai.ClassifyOptions{Difficulties: pick(KindDifficulty), QuestionTypes: pick(KindQuestionType)}, nil
}
