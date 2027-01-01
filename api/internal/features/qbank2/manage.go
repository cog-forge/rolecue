package qbank2

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func mustJSON(v any) []byte {
	raw, err := json.Marshal(v)
	if err != nil {
		return []byte("{}")
	}
	return raw
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

var validColors = map[string]struct{}{"gray": {}, "red": {}, "orange": {}, "yellow": {}, "green": {}, "teal": {}, "blue": {}, "purple": {}, "pink": {}}

var hexColor = regexp.MustCompile("^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")

// normalizeColor accepts a palette name or a hex colour (fff, #fff, ffffff, #FFFFFF) and returns the stored form:
// the palette name, or lower-case #rrggbb.
func normalizeColor(c string) (string, bool) {
	c = strings.TrimSpace(c)
	if _, ok := validColors[c]; ok {
		return c, true
	}
	m := hexColor.FindStringSubmatch(c)
	if m == nil {
		return "", false
	}
	h := strings.ToLower(m[1])
	if len(h) == 3 {
		h = string([]byte{h[0], h[0], h[1], h[1], h[2], h[2]})
	}
	return "#" + h, true
}

// ---- labels ----

// ListLabels returns the owner's and the system labels with usage counts.
func (s *Service) ListLabels(ctx context.Context, ownerID uuid.UUID, role string, includeArchived bool) ([]Label, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	if s.cache == nil {
		return s.store.listLabels(ctx, ownerID, includeArchived)
	}
	key := fmt.Sprintf("qb2:labels:%s:o%d:g%d:a%t",
		ownerID.String(),
		s.cache.Epoch(cache.NSQBankOwner(ownerID)),
		s.cache.Epoch(cache.NSQBankGlobal()),
		includeArchived,
	)
	items, err := cache.GetOrLoad(ctx, s.cache, key, 120*time.Second, func(loadCtx context.Context) ([]Label, error) {
		return s.store.listLabels(loadCtx, ownerID, includeArchived)
	})
	if err != nil || items == nil {
		return items, err
	}
	out := make([]Label, len(items))
	copy(out, items)
	return out, nil
}

// LabelInput is the body of label create / update.
type LabelInput struct {
	Name        *string
	Color       *string
	Description *string
	SetDesc     bool
	Archived    *bool
}

func normalizeLabelName(name string) (string, string, error) {
	// Length first, so an over-long or blank name says so instead of the general "not valid".
	display := strings.TrimSpace(textsafe.Clean(name))
	switch n := utf8.RuneCountInString(display); {
	case n < 1:
		return "", "", refuse("label name must be 1 to 32 characters", apperror.Field("name", apperror.ReasonRequired))
	case n > 32:
		return "", "", refuse("label name must be 1 to 32 characters", apperror.TooLong("name", 32))
	}
	tags, err := questiontext.NormalizeTags([]string{name})
	if err != nil || len(tags) != 1 {
		reason := apperror.ReasonInvalid
		if errors.Is(err, questiontext.ErrTagUnsafe) {
			reason = apperror.ReasonUnsafe
		}
		return "", "", refuse("label name must be 1 to 32 characters and contain no instructions", apperror.Field("name", reason))
	}
	return display, tags[0], nil
}

// CreateLabel creates a recruiter label (or a system label when scope is admin).
func (s *Service) CreateLabel(ctx context.Context, userID uuid.UUID, role, name, color string, description *string) (Label, error) {
	if role != "recruiter" && role != "admin" {
		return Label{}, apperror.New(apperror.CodeForbidden, "access denied")
	}
	display, slug, err := normalizeLabelName(name)
	if err != nil {
		return Label{}, err
	}
	if color == "" {
		color = "gray"
	}
	normalized, ok := normalizeColor(color)
	if !ok {
		return Label{}, refuse("colour must be a palette name or a hex colour such as #fff or #3366ff", apperror.Field("color", apperror.ReasonInvalid))
	}
	color = normalized
	if err := requireReadable(display, "name"); err != nil {
		return Label{}, err
	}
	var owner *uuid.UUID
	if role == "recruiter" {
		owner = &userID
	}
	var desc *string
	if description != nil {
		d := strings.TrimSpace(textsafe.Clean(*description))
		if utf8.RuneCountInString(d) > 200 {
			return Label{}, refuse("description is limited to 200 characters", apperror.TooLong("description", 200))
		}
		if d != "" {
			desc = &d
		}
	}
	var l Label
	err = s.withRoom(ctx, owner, KeyMaxLabels, `SELECT count(*) FROM public.bank_labels WHERE owner_id=$1 AND archived_at IS NULL`,
		func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, `INSERT INTO public.bank_labels (owner_id, name, slug, color, description) VALUES ($1,$2,$3,$4,$5)
				RETURNING id, name, slug, color, description, owner_id IS NULL, archived_at`, owner, display, slug, color, desc).
				Scan(&l.ID, &l.Name, &l.Slug, &l.Color, &l.Description, &l.System, &l.ArchivedAt)
		})
	if isUniqueViolation(err) {
		return Label{}, apperror.New(apperror.CodeQuestionBankLabelExists, "a label with this name already exists").WithFields(apperror.Field("name", apperror.ReasonDuplicate))
	}
	if err == nil {
		s.bumpRoleScoped(role, userID)
	}
	return l, err
}

// UpdateLabel renames, recolours or archives a label. The slug (the identity) never changes.
func (s *Service) UpdateLabel(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID, in LabelInput) (Label, error) {
	if role != "recruiter" && role != "admin" {
		return Label{}, apperror.New(apperror.CodeForbidden, "access denied")
	}
	sets, args := []string{}, []any{id}
	add := func(col string, v any) {
		args = append(args, v)
		sets = append(sets, col+" = $"+strconv.Itoa(len(args)))
	}
	if in.Name != nil {
		display, _, err := normalizeLabelName(*in.Name)
		if err != nil {
			return Label{}, err
		}
		add("name", display)
	}
	if in.Color != nil {
		normalized, ok := normalizeColor(*in.Color)
		if !ok {
			return Label{}, refuse("colour must be a palette name or a hex colour such as #fff or #3366ff", apperror.Field("color", apperror.ReasonInvalid))
		}
		add("color", normalized)
	}
	if in.SetDesc {
		var d *string
		if in.Description != nil {
			t := strings.TrimSpace(textsafe.Clean(*in.Description))
			if utf8.RuneCountInString(t) > 200 {
				return Label{}, refuse("description is limited to 200 characters", apperror.TooLong("description", 200))
			}
			if t != "" {
				d = &t
			}
		}
		add("description", d)
	}
	if in.Archived != nil {
		if *in.Archived {
			sets = append(sets, "archived_at = now()")
		} else {
			sets = append(sets, "archived_at = NULL")
		}
	}
	if len(sets) == 0 {
		return Label{}, invalid("nothing to update")
	}
	scope := "owner_id = $" + strconv.Itoa(len(args)+1)
	args = append(args, userID)
	if role == "admin" {
		scope = "owner_id IS NULL"
		args = args[:len(args)-1]
	}
	var l Label
	err := s.writeWithinLimit(ctx, userID, role, in.Archived, "bank_labels", KeyMaxLabels, id, func(q rowQuerier) error {
		return q.QueryRow(ctx, "UPDATE public.bank_labels SET "+strings.Join(sets, ", ")+" WHERE id = $1 AND "+scope+
			" RETURNING id, name, slug, color, description, owner_id IS NULL, archived_at", args...).
			Scan(&l.ID, &l.Name, &l.Slug, &l.Color, &l.Description, &l.System, &l.ArchivedAt)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return Label{}, apperror.New(apperror.CodeReusableQuestionNotFound, "label not found")
	}
	if isUniqueViolation(err) {
		return Label{}, apperror.New(apperror.CodeQuestionBankLabelExists, "a label with this name already exists").WithFields(apperror.Field("name", apperror.ReasonDuplicate))
	}
	if err == nil {
		s.bumpRoleScoped(role, userID)
	}
	return l, err
}

// ---- custom field definitions ----

// FieldDefInput is the body of custom field create / update.
type FieldDefInput struct {
	Key      string
	Name     string
	Type     string
	Options  []FieldOption
	Required bool
	Archived *bool
	Position *int
}

var fieldKeyRe = regexp.MustCompile(`^[a-z][a-z0-9_]{1,31}$`)

var reservedKeys = map[string]struct{}{"status": {}, "labels": {}, "difficulty": {}, "level": {}, "topic": {}, "source": {}, "created": {}, "updated": {}, "used": {}}

func cleanOptions(in []FieldOption) ([]FieldOption, error) {
	if len(in) > 50 {
		return nil, refuse("a select field has at most 50 options", apperror.FieldIssue{Field: "options", Reason: apperror.ReasonTooMany, Params: map[string]int{"max": 50}})
	}
	seen := map[string]struct{}{}
	// A choice list with nothing to choose would show on every question and never take a value.
	if len(in) == 0 {
		return nil, refuse("a select field needs at least one option", apperror.FieldIssue{Field: "options", Reason: apperror.ReasonTooFew, Params: map[string]int{"min": 1}})
	}
	labels := map[string]bool{}
	out := make([]FieldOption, 0, len(in))
	for index, o := range in {
		label, err := cleanShort(o.Label, 40, apperror.FieldIssue{Field: "options.label"}.At(index))
		if err != nil {
			return nil, err
		}
		if labels[strings.ToLower(label)] {
			return nil, refuse("two options have the same name", apperror.FieldIssue{Field: "options.label", Reason: apperror.ReasonDuplicate}.At(index))
		}
		labels[strings.ToLower(label)] = true
		id := o.ID
		if id == "" {
			id = "opt_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:10]
		}
		if !regexp.MustCompile(`^[a-z0-9_]{1,40}$`).MatchString(id) {
			return nil, invalid("invalid option id")
		}
		if _, dup := seen[id]; dup {
			return nil, invalid("duplicate option id")
		}
		seen[id] = struct{}{}
		color := o.Color
		if color != "" {
			if _, ok := normalizeColor(color); !ok {
				return nil, invalid("unknown option colour")
			}
		}
		out = append(out, FieldOption{ID: id, Label: label, Color: color})
	}
	return out, nil
}

// ListFieldDefinitions returns the owner's and the system custom fields.
func (s *Service) ListFieldDefinitions(ctx context.Context, ownerID uuid.UUID, role string, includeArchived bool) ([]FieldDefinition, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	if s.cache == nil {
		return s.store.listFieldDefs(ctx, ownerID, includeArchived)
	}
	key := fmt.Sprintf("qb2:fdefs:%s:o%d:g%d:a%t",
		ownerID.String(),
		s.cache.Epoch(cache.NSQBankOwner(ownerID)),
		s.cache.Epoch(cache.NSQBankGlobal()),
		includeArchived,
	)
	items, err := cache.GetOrLoad(ctx, s.cache, key, 180*time.Second, func(loadCtx context.Context) ([]FieldDefinition, error) {
		return s.store.listFieldDefs(loadCtx, ownerID, includeArchived)
	})
	if err != nil || items == nil {
		return items, err
	}
	out := make([]FieldDefinition, len(items))
	copy(out, items)
	return out, nil
}

// CreateFieldDefinition creates a custom field (recruiter: entitlement gated; admin: system field).
func (s *Service) CreateFieldDefinition(ctx context.Context, userID uuid.UUID, role string, in FieldDefInput) (FieldDefinition, error) {
	if role != "recruiter" && role != "admin" {
		return FieldDefinition{}, apperror.New(apperror.CodeForbidden, "access denied")
	}
	if !fieldKeyRe.MatchString(in.Key) {
		return FieldDefinition{}, refuse("key must be lowercase letters, digits and underscores, starting with a letter", apperror.Field("key", apperror.ReasonInvalid))
	}
	if _, bad := reservedKeys[in.Key]; bad {
		return FieldDefinition{}, refuse("this key is reserved", apperror.Field("key", apperror.ReasonDuplicate))
	}
	name, err := cleanShort(in.Name, 40, apperror.FieldIssue{Field: "name"})
	if err != nil {
		return FieldDefinition{}, err
	}
	switch in.Type {
	case "text", "number", "select", "multi_select", "date", "boolean", "url":
	default:
		return FieldDefinition{}, refuse("unknown field type", apperror.Field("type", apperror.ReasonInvalid))
	}
	opts := []FieldOption{}
	if in.Type == "select" || in.Type == "multi_select" {
		if opts, err = cleanOptions(in.Options); err != nil {
			return FieldDefinition{}, err
		}
	}
	var owner *uuid.UUID
	if role == "recruiter" {
		owner = &userID
	}
	taken, err := s.fieldNames(ctx, owner, uuid.Nil)
	if err != nil {
		return FieldDefinition{}, err
	}
	if err := checkFieldName(name, taken); err != nil {
		return FieldDefinition{}, err
	}
	var d FieldDefinition
	var raw []byte
	err = s.withRoom(ctx, owner, KeyMaxCustomFields, `SELECT count(*) FROM public.bank_field_definitions WHERE owner_id=$1 AND archived_at IS NULL`, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `INSERT INTO public.bank_field_definitions (owner_id, key, name, type, options, required, position)
		VALUES ($1,$2,$3,$4,$5,$6, COALESCE((SELECT max(position)+1 FROM public.bank_field_definitions WHERE owner_id IS NOT DISTINCT FROM $1), 0))
		RETURNING id, key, name, type, options, required, owner_id IS NULL, archived_at, position`,
			owner, in.Key, name, in.Type, mustJSON(opts), in.Required).
			Scan(&d.ID, &d.Key, &d.Name, &d.Type, &raw, &d.Required, &d.System, &d.ArchivedAt, &d.Position)
	})
	if isUniqueViolation(err) {
		return FieldDefinition{}, apperror.New(apperror.CodeQuestionBankFieldInvalid, "a field with this key already exists").WithFields(apperror.Field("key", apperror.ReasonDuplicate))
	}
	if err != nil {
		return FieldDefinition{}, err
	}
	d.Options = opts
	s.bumpRoleScoped(role, userID)
	return d, nil
}

// UpdateFieldDefinition renames, reorders, edits options of or archives a field. Type and key are immutable.
func (s *Service) UpdateFieldDefinition(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID, in FieldDefInput) (FieldDefinition, error) {
	if role != "recruiter" && role != "admin" {
		return FieldDefinition{}, apperror.New(apperror.CodeForbidden, "access denied")
	}
	scope, scopeArg := "owner_id = $2", any(userID)
	if role == "admin" {
		scope, scopeArg = "owner_id IS NULL AND $2::uuid IS NOT NULL", any(userID)
	}
	var curType, curKey string
	var curOptsRaw []byte
	if err := s.pool.QueryRow(ctx, `SELECT type, key, options FROM public.bank_field_definitions WHERE id=$1 AND `+scope, id, scopeArg).Scan(&curType, &curKey, &curOptsRaw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return FieldDefinition{}, apperror.New(apperror.CodeReusableQuestionNotFound, "field not found")
		}
		return FieldDefinition{}, err
	}
	var newOpts []FieldOption
	sets, args := []string{}, []any{id, scopeArg}
	add := func(col string, v any) {
		args = append(args, v)
		sets = append(sets, col+" = $"+strconv.Itoa(len(args)))
	}
	if in.Name != "" {
		name, err := cleanShort(in.Name, 40, apperror.FieldIssue{Field: "name"})
		if err != nil {
			return FieldDefinition{}, err
		}
		var owner *uuid.UUID
		if role == "recruiter" {
			owner = &userID
		}
		taken, err := s.fieldNames(ctx, owner, id)
		if err != nil {
			return FieldDefinition{}, err
		}
		if err := checkFieldName(name, taken); err != nil {
			return FieldDefinition{}, err
		}
		add("name", name)
	}
	if in.Options != nil {
		if curType != "select" && curType != "multi_select" {
			return FieldDefinition{}, invalid("only select fields have options")
		}
		opts, err := cleanOptions(in.Options)
		if err != nil {
			return FieldDefinition{}, err
		}
		add("options", mustJSON(opts))
		newOpts = opts
	}
	if in.Position != nil {
		add("position", *in.Position)
	}
	add("required", in.Required)
	if in.Archived != nil {
		if *in.Archived {
			sets = append(sets, "archived_at = now()")
		} else {
			sets = append(sets, "archived_at = NULL")
		}
	}
	var d FieldDefinition
	var raw []byte
	// in.Archived false means restore.
	err := s.writeWithinLimit(ctx, userID, role, in.Archived, "bank_field_definitions", KeyMaxCustomFields, id, func(q rowQuerier) error {
		return q.QueryRow(ctx, "UPDATE public.bank_field_definitions SET "+strings.Join(sets, ", ")+" WHERE id = $1 AND "+scope+
			" RETURNING id, key, name, type, options, required, owner_id IS NULL, archived_at, position", args...).
			Scan(&d.ID, &d.Key, &d.Name, &d.Type, &raw, &d.Required, &d.System, &d.ArchivedAt, &d.Position)
	})
	if err != nil {
		return FieldDefinition{}, err
	}
	d.Options = []FieldOption{}
	_ = json.Unmarshal(raw, &d.Options)
	if newOpts != nil {
		if err := s.dropRemovedOptions(ctx, userID, role, curKey, curType, curOptsRaw, newOpts); err != nil {
			return FieldDefinition{}, err
		}
	}
	s.bumpRoleScoped(role, userID)
	return d, nil
}

// dropRemovedOptions clears option ids that an edit removed from the values questions hold, so no question keeps
// a value the field no longer offers (and filters never match a ghost option).
func (s *Service) dropRemovedOptions(ctx context.Context, userID uuid.UUID, role, key, typ string, oldRaw []byte, now []FieldOption) error {
	var old []FieldOption
	_ = json.Unmarshal(oldRaw, &old)
	keep := map[string]struct{}{}
	for _, o := range now {
		keep[o.ID] = struct{}{}
	}
	removed := []string{}
	for _, o := range old {
		if _, ok := keep[o.ID]; !ok {
			removed = append(removed, o.ID)
		}
	}
	if len(removed) == 0 {
		return nil
	}
	owner := "AND q.owner_id = $3"
	args := []any{key, removed, userID}
	if role == "admin" {
		owner, args = "", []any{key, removed}
	}
	if typ == "select" {
		_, err := s.pool.Exec(ctx, `UPDATE public.reusable_questions q SET custom_fields = q.custom_fields - $1::text
			WHERE q.custom_fields ->> $1::text = ANY($2::text[]) `+owner, args...)
		return err
	}
	_, err := s.pool.Exec(ctx, `UPDATE public.reusable_questions q SET custom_fields = CASE
			WHEN jsonb_array_length(f.kept) = 0 THEN q.custom_fields - $1::text
			ELSE jsonb_set(q.custom_fields, ARRAY[$1::text], f.kept) END
		FROM (SELECT q2.id, COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements_text(q2.custom_fields -> $1::text) e WHERE e <> ALL($2::text[])), '[]'::jsonb) AS kept
		      FROM public.reusable_questions q2 WHERE jsonb_typeof(q2.custom_fields -> $1::text) = 'array') f
		WHERE q.id = f.id `+owner, args...)
	return err
}

// customFieldError refuses one custom field value; the form names it custom_fields.<key>.
func customFieldError(key, msg, reason string) error {
	return apperror.New(apperror.CodeQuestionBankFieldInvalid, key+": "+msg).
		WithFields(apperror.Field("custom_fields."+key, reason))
}

// validateCustom checks values against definitions. A nil value clears the field.
func validateCustom(defs []FieldDefinition, in map[string]any) (map[string]any, error) {
	byKey := map[string]FieldDefinition{}
	for _, d := range defs {
		byKey[d.Key] = d
	}
	out := make(map[string]any, len(in))
	bad := func(k, msg string) error {
		reason := apperror.ReasonInvalid
		if msg == "is required" {
			reason = apperror.ReasonRequired
		}
		return customFieldError(k, msg, reason)
	}
	for k, v := range in {
		d, ok := byKey[k]
		if !ok {
			return nil, bad(k, "unknown field")
		}
		if v == nil {
			if d.Required {
				return nil, bad(k, "is required")
			}
			out[k] = nil
			continue
		}
		switch d.Type {
		case "text", "url":
			str, ok := v.(string)
			if !ok {
				return nil, bad(k, "must be text")
			}
			str = strings.TrimSpace(textsafe.Clean(str))
			if utf8.RuneCountInString(str) > 500 || textsafe.LooksLikeInjection(str) {
				return nil, bad(k, "is too long or unsafe")
			}
			if d.Type == "url" && str != "" {
				u, err := url.Parse(str)
				if err != nil || (u.Scheme != "http" && u.Scheme != "https") || strings.Trim(u.Hostname(), ".") == "" {
					return nil, bad(k, "must be an http(s) URL")
				}
			}
			out[k] = str
		case "number":
			f, ok := v.(float64)
			if !ok {
				return nil, bad(k, "must be a number")
			}
			if math.Abs(f) > maxCustomNumber {
				return nil, bad(k, "is out of range")
			}
			out[k] = f
		case "boolean":
			b, ok := v.(bool)
			if !ok {
				return nil, bad(k, "must be true or false")
			}
			out[k] = b
		case "date":
			str, ok := v.(string)
			if !ok {
				return nil, bad(k, "must be a date")
			}
			day, err := time.Parse("2006-01-02", str)
			if err != nil {
				return nil, bad(k, "must be a date like 2026-01-31")
			}
			if day.Year() < 1900 || day.Year() > 2100 {
				return nil, bad(k, "must be between the years 1900 and 2100")
			}
			out[k] = str
		case "select":
			str, ok := v.(string)
			if !ok || !hasOption(d, str) {
				return nil, bad(k, "must be one of the options")
			}
			out[k] = str
		case "multi_select":
			arr, ok := v.([]any)
			if !ok || len(arr) > 50 {
				return nil, bad(k, "must be a list of options")
			}
			ids := make([]string, 0, len(arr))
			for _, e := range arr {
				str, ok := e.(string)
				if !ok || !hasOption(d, str) {
					return nil, bad(k, "must be a list of options")
				}
				if !slices.Contains(ids, str) {
					ids = append(ids, str)
				}
			}
			out[k] = ids
		}
	}
	for _, d := range defs {
		if d.Required && d.ArchivedAt == nil {
			if val, present := in[d.Key]; present && val == nil {
				return nil, bad(d.Key, "is required")
			}
		}
	}
	return out, nil
}

func hasOption(d FieldDefinition, id string) bool {
	for _, o := range d.Options {
		if o.ID == id {
			return true
		}
	}
	return false
}

// maxCustomNumber is the largest size a number field takes; beyond it a value is a typing accident.
const maxCustomNumber = 1e12

// fieldNames returns the names of the live custom fields an owner sees (their own and the system ones), without
// the field being renamed.
func (s *Service) fieldNames(ctx context.Context, owner *uuid.UUID, except uuid.UUID) ([]string, error) {
	rows, err := s.pool.Query(ctx, `SELECT name FROM public.bank_field_definitions
		WHERE archived_at IS NULL AND (owner_id IS NULL OR owner_id = $1) AND id <> $2`, owner, except)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// ---- saved filters ----

// SavedFilterInput is the body of saved filter create / update.
type SavedFilterInput struct {
	Name      string
	Filter    json.RawMessage
	Sort      json.RawMessage
	Columns   json.RawMessage
	IsStarred *bool
}

// ListSavedFilters returns the owner's saved filters.
func (s *Service) ListSavedFilters(ctx context.Context, ownerID uuid.UUID, role string) ([]SavedFilter, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	if s.cache == nil {
		return s.store.savedFilters(ctx, ownerID)
	}
	key := fmt.Sprintf("qb2:sfilt:%s:o%d", ownerID.String(), s.cache.Epoch(cache.NSQBankOwner(ownerID)))
	items, err := cache.GetOrLoad(ctx, s.cache, key, 180*time.Second, func(loadCtx context.Context) ([]SavedFilter, error) {
		return s.store.savedFilters(loadCtx, ownerID)
	})
	if err != nil || items == nil {
		return items, err
	}
	out := make([]SavedFilter, len(items))
	copy(out, items)
	return out, nil
}

func (s *Service) validateFilterJSON(ctx context.Context, ownerID uuid.UUID, raw json.RawMessage) error {
	var n Node
	if err := json.Unmarshal(raw, &n); err != nil {
		return filterErr("filter is not valid")
	}
	reg, err := s.registry(ctx, ownerID)
	if err != nil {
		return err
	}
	return reg.Validate(n)
}

// CreateSavedFilter stores a named filter within the plan limit.
func (s *Service) CreateSavedFilter(ctx context.Context, ownerID uuid.UUID, role string, in SavedFilterInput) (SavedFilter, error) {
	if err := requireRecruiter(role); err != nil {
		return SavedFilter{}, err
	}
	name, err := cleanShort(in.Name, 60, apperror.FieldIssue{Field: "name"})
	if err != nil {
		return SavedFilter{}, err
	}
	if len(in.Filter) == 0 {
		in.Filter = json.RawMessage(`{}`)
	}
	if err := s.validateFilterJSON(ctx, ownerID, in.Filter); err != nil {
		return SavedFilter{}, err
	}
	if len(in.Sort) == 0 {
		in.Sort = json.RawMessage(`[]`)
	}
	if len(in.Columns) == 0 {
		in.Columns = json.RawMessage(`[]`)
	}
	var id uuid.UUID
	err = s.withRoom(ctx, &ownerID, KeyMaxSavedFilters, `SELECT count(*) FROM public.bank_saved_filters WHERE owner_id=$1`,
		func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, `INSERT INTO public.bank_saved_filters (owner_id, name, filter, sort, columns, is_starred) VALUES ($1,$2,$3,$4,$5,COALESCE($6,false)) RETURNING id`,
				ownerID, name, []byte(in.Filter), []byte(in.Sort), []byte(in.Columns), in.IsStarred).Scan(&id)
		})
	if isUniqueViolation(err) {
		return SavedFilter{}, apperror.New(apperror.CodeQuestionBankLabelExists, "a saved filter with this name already exists").WithFields(apperror.Field("name", apperror.ReasonDuplicate))
	}
	if err != nil {
		return SavedFilter{}, err
	}
	s.bumpOwner(ownerID, false)
	return s.savedFilter(ctx, ownerID, id)
}

func (s *Service) savedFilter(ctx context.Context, ownerID, id uuid.UUID) (SavedFilter, error) {
	all, err := s.store.savedFilters(ctx, ownerID)
	if err != nil {
		return SavedFilter{}, err
	}
	for _, f := range all {
		if f.ID == id {
			return f, nil
		}
	}
	return SavedFilter{}, apperror.New(apperror.CodeReusableQuestionNotFound, "saved filter not found")
}

// UpdateSavedFilter changes name, filter, sort, columns or the star.
func (s *Service) UpdateSavedFilter(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID, in SavedFilterInput) (SavedFilter, error) {
	if err := requireRecruiter(role); err != nil {
		return SavedFilter{}, err
	}
	sets, args := []string{"updated_at = now()"}, []any{id, ownerID}
	add := func(col string, v any) {
		args = append(args, v)
		sets = append(sets, col+" = $"+strconv.Itoa(len(args)))
	}
	if in.Name != "" {
		name, err := cleanShort(in.Name, 60, apperror.FieldIssue{Field: "name"})
		if err != nil {
			return SavedFilter{}, err
		}
		add("name", name)
	}
	if len(in.Filter) > 0 {
		if err := s.validateFilterJSON(ctx, ownerID, in.Filter); err != nil {
			return SavedFilter{}, err
		}
		add("filter", []byte(in.Filter))
	}
	if len(in.Sort) > 0 {
		add("sort", []byte(in.Sort))
	}
	if len(in.Columns) > 0 {
		add("columns", []byte(in.Columns))
	}
	if in.IsStarred != nil {
		add("is_starred", *in.IsStarred)
	}
	tag, err := s.pool.Exec(ctx, "UPDATE public.bank_saved_filters SET "+strings.Join(sets, ", ")+" WHERE id=$1 AND owner_id=$2", args...)
	if isUniqueViolation(err) {
		return SavedFilter{}, apperror.New(apperror.CodeQuestionBankLabelExists, "a saved filter with this name already exists").WithFields(apperror.Field("name", apperror.ReasonDuplicate))
	}
	if err != nil {
		return SavedFilter{}, err
	}
	if tag.RowsAffected() == 0 {
		return SavedFilter{}, apperror.New(apperror.CodeReusableQuestionNotFound, "saved filter not found")
	}
	s.bumpOwner(ownerID, false)
	return s.savedFilter(ctx, ownerID, id)
}

// DeleteSavedFilter removes one.
func (s *Service) DeleteSavedFilter(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID) error {
	if err := requireRecruiter(role); err != nil {
		return err
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM public.bank_saved_filters WHERE id=$1 AND owner_id=$2`, id, ownerID)
	if err == nil {
		s.bumpOwner(ownerID, false)
	}
	return err
}

// ---- entitlements for the signed-in user and for Admin ----

// MyEntitlements returns effective limits with source and usage.
func (s *Service) MyEntitlements(ctx context.Context, userID uuid.UUID, role string) ([]Entitlement, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	return s.entitlementsFor(ctx, userID)
}

func (s *Service) entitlementsFor(ctx context.Context, userID uuid.UUID) ([]Entitlement, error) {
	usage := map[string]int64{}
	var active, labels, fields, filters, options int64
	_ = s.pool.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM public.reusable_questions WHERE owner_id=$1 AND is_active),
		(SELECT count(*) FROM public.bank_labels WHERE owner_id=$1 AND archived_at IS NULL),
		(SELECT count(*) FROM public.bank_field_definitions WHERE owner_id=$1 AND archived_at IS NULL),
		(SELECT count(*) FROM public.bank_saved_filters WHERE owner_id=$1),
		-- the limit applies to each list, so the busiest list is the usage that matters
		(SELECT COALESCE(max(c), 0) FROM (SELECT count(*) AS c FROM public.bank_options WHERE owner_id=$1 AND is_custom GROUP BY kind) x)`, userID).
		Scan(&active, &labels, &fields, &filters, &options)
	usage[KeyMaxActive], usage[KeyMaxLabels], usage[KeyMaxCustomFields], usage[KeyMaxSavedFilters] = active, labels, fields, filters
	usage[KeyMaxCustomOptions] = options
	return s.Ents.List(ctx, userID, func(key string) *int64 {
		if v, ok := usage[key]; ok {
			return &v
		}
		return nil
	})
}

// AdminAccountEntitlements is the Limits tab payload.
type AdminAccountEntitlements struct {
	Effective []Entitlement     `json:"effective"`
	Overrides []AccountOverride `json:"overrides"`
}

// AdminAccount returns effective values (with source) and stored overrides of one account.
func (s *Service) AdminAccount(ctx context.Context, role string, userID uuid.UUID) (AdminAccountEntitlements, error) {
	if err := requireAdmin(role); err != nil {
		return AdminAccountEntitlements{}, err
	}
	eff, err := s.entitlementsFor(ctx, userID)
	if err != nil {
		return AdminAccountEntitlements{}, err
	}
	ov, err := s.Ents.Overrides(ctx, userID)
	return AdminAccountEntitlements{Effective: eff, Overrides: ov}, err
}

// AdminSetOverride sets or clears one account override.
func (s *Service) AdminSetOverride(ctx context.Context, adminID uuid.UUID, role string, userID uuid.UUID, key string, value any, reason string, expires *time.Time) error {
	if err := requireAdmin(role); err != nil {
		return err
	}
	if err := s.Ents.SetOverride(ctx, adminID, userID, key, value, reason, expires); err != nil {
		return err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal(), cache.NSQBankOwner(userID))
	}
	return nil
}

// AdminDefinitions lists definitions with system defaults.
func (s *Service) AdminDefinitions(ctx context.Context, role string) ([]Definition, error) {
	if err := requireAdmin(role); err != nil {
		return nil, err
	}
	return s.Ents.Definitions(ctx)
}

// AdminSetDefault edits a system default.
func (s *Service) AdminSetDefault(ctx context.Context, adminID uuid.UUID, role, key string, value any) error {
	if err := requireAdmin(role); err != nil {
		return err
	}
	if err := s.Ents.SetSystemDefault(ctx, adminID, key, value); err != nil {
		return err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal())
	}
	return nil
}

// AdminPlans returns the plan matrix.
func (s *Service) AdminPlans(ctx context.Context, role string) (map[string]map[string]any, error) {
	if err := requireAdmin(role); err != nil {
		return nil, err
	}
	return s.Ents.PlanMatrix(ctx)
}

// AdminSetPlan edits one plan cell.
func (s *Service) AdminSetPlan(ctx context.Context, adminID uuid.UUID, role, tier, key string, value any) error {
	if err := requireAdmin(role); err != nil {
		return err
	}
	if err := s.Ents.SetPlanValue(ctx, adminID, tier, key, value); err != nil {
		return err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal())
	}
	return nil
}

// DeleteFieldDefinition permanently removes a custom field: the definition, its value on every question it was
// set on, and its place in pinned filter fields. Recruiters delete their own fields; admins delete system fields.
// Returns how many questions held a value.
func (s *Service) DeleteFieldDefinition(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID) (int64, error) {
	if role != "recruiter" && role != "admin" {
		return 0, apperror.New(apperror.CodeForbidden, "access denied")
	}
	scope := "owner_id = $2"
	if role == "admin" {
		scope = "owner_id IS NULL AND $2::uuid IS NOT NULL"
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var key string
	if err := tx.QueryRow(ctx, `SELECT key FROM public.bank_field_definitions WHERE id=$1 AND `+scope+` FOR UPDATE`, id, userID).Scan(&key); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, apperror.New(apperror.CodeReusableQuestionNotFound, "field not found")
		}
		return 0, err
	}
	var cleared int64
	if role == "admin" {
		tag, err := tx.Exec(ctx, `UPDATE public.reusable_questions q SET custom_fields = q.custom_fields - $1::text
			WHERE q.custom_fields ? $1::text
			  AND NOT EXISTS (SELECT 1 FROM public.bank_field_definitions o WHERE o.owner_id = q.owner_id AND o.key = $1::text)`, key)
		if err != nil {
			return 0, err
		}
		cleared = tag.RowsAffected()
	} else {
		tag, err := tx.Exec(ctx, `UPDATE public.reusable_questions SET custom_fields = custom_fields - $1::text
			WHERE owner_id = $2 AND custom_fields ? $1::text`, key, userID)
		if err != nil {
			return 0, err
		}
		cleared = tag.RowsAffected()
	}
	pinScope, pinArgs := "", []any{"cf." + key}
	if role != "admin" {
		pinScope, pinArgs = " AND user_id = $2", append(pinArgs, userID)
	}
	if _, err := tx.Exec(ctx, `UPDATE public.user_configs SET feature_flags = jsonb_set(feature_flags, '{bank_pinned_fields}',
			COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(feature_flags -> 'bank_pinned_fields') e WHERE e <> to_jsonb($1::text)), '[]'::jsonb))
		WHERE jsonb_typeof(feature_flags -> 'bank_pinned_fields') = 'array'`+pinScope, pinArgs...); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM public.bank_field_definitions WHERE id = $1`, id); err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	s.bumpRoleScoped(role, userID)
	return cleared, nil
}

// DeleteLabel permanently removes a label and detaches it from every question that carried it. The questions
// themselves are untouched. Recruiters delete their own labels, Admins the system ones. It returns how many
// questions were detached.
func (s *Service) DeleteLabel(ctx context.Context, userID uuid.UUID, role string, id uuid.UUID) (int64, error) {
	if role != "recruiter" && role != "admin" {
		return 0, apperror.New(apperror.CodeForbidden, "access denied")
	}
	scope, args := "owner_id = $2", []any{id, userID}
	if role == "admin" {
		scope, args = "owner_id IS NULL", []any{id}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var found uuid.UUID
	if err := tx.QueryRow(ctx, "SELECT id FROM public.bank_labels WHERE id = $1 AND "+scope+" FOR UPDATE", args...).Scan(&found); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, apperror.New(apperror.CodeReusableQuestionNotFound, "label not found")
		}
		return 0, err
	}
	tag, err := tx.Exec(ctx, "DELETE FROM public.reusable_question_labels WHERE label_id = $1", id)
	if err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, "DELETE FROM public.bank_labels WHERE id = $1", id); err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	s.bumpRoleScoped(role, userID)
	return tag.RowsAffected(), nil
}

// PrepareCreateCustom validates the custom field values sent with a new question and refuses the question
// when a required field of the account has no value. It returns the cleaned values to store.
func (s *Service) PrepareCreateCustom(ctx context.Context, owner uuid.UUID, in map[string]any) (map[string]any, error) {
	defs, err := s.store.listFieldDefs(ctx, owner, false)
	if err != nil {
		return nil, err
	}
	given := make(map[string]any, len(in))
	for k, v := range in {
		if v != nil {
			given[k] = v
		}
	}
	cleaned, err := validateCustom(defs, given)
	if err != nil {
		return nil, err
	}
	for _, d := range defs {
		if d.Required && d.ArchivedAt == nil && !hasValue(cleaned[d.Key]) {
			return nil, customFieldError(d.Key, "is required", apperror.ReasonRequired)
		}
	}
	return cleaned, nil
}

// SaveCustomOnCreate stores the values validated by PrepareCreateCustom on the question just created.
func (s *Service) SaveCustomOnCreate(ctx context.Context, owner uuid.UUID, id uuid.UUID, updatedAt time.Time, custom map[string]any) error {
	if len(custom) == 0 {
		return nil
	}
	_, err := s.Patch(ctx, owner, "recruiter", id, PatchInput{ExpectedUpdatedAt: updatedAt, CustomFields: custom})
	return err
}

// SaveCustomOnSaved stores custom values on a question a bulk save has just created.
func (s *Service) SaveCustomOnSaved(ctx context.Context, owner, id uuid.UUID, custom map[string]any) error {
	var updatedAt time.Time
	if err := s.pool.QueryRow(ctx, `SELECT updated_at FROM public.reusable_questions WHERE id=$1 AND owner_id=$2`, id, owner).Scan(&updatedAt); err != nil {
		return err
	}
	return s.SaveCustomOnCreate(ctx, owner, id, updatedAt, custom)
}

// hasValue reports whether a stored custom value counts as filled in (false and 0 do).
func hasValue(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case string:
		return strings.TrimSpace(x) != ""
	case []string:
		return len(x) > 0
	case []any:
		return len(x) > 0
	}
	return true
}
