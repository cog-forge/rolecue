package qbank2

import (
	"sort"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"golang.org/x/text/unicode/norm"
)

// Configurable vocabularies. Every list has system values with stable keys; an account can rename, recolour,
// describe, reorder and hide them, and add values of its own. Questions store the key, never the name.
const (
	KindStatus        = "status"
	KindDifficulty    = "difficulty"
	KindQuestionType  = "question_type"
	KindSeniority     = "seniority"
	KindArchiveReason = "archive_reason"
)

// OptionKinds lists every configurable vocabulary in display order.
var OptionKinds = []string{KindStatus, KindDifficulty, KindQuestionType, KindSeniority, KindArchiveReason}

const (
	maxOptionNameRunes = 40
	maxOptionDescRunes = 200
	maxOptionKeyLen    = 40
	// maxOptionsPerKind bounds one list regardless of plan so a pick list stays usable.
	maxOptionsPerKind = 60
)

// Option is one value of a configurable vocabulary as the account sees it.
type Option struct {
	Kind         string  `json:"kind" enums:"status,difficulty,question_type,seniority,archive_reason"`
	Key          string  `json:"key"`
	Name         string  `json:"name"`
	DefaultName  string  `json:"default_name"`
	Color        string  `json:"color"`
	DefaultColor string  `json:"default_color"`
	Description  *string `json:"description"`
	Position     int     `json:"position"`
	System       bool    `json:"system"`
	Hidden       bool    `json:"hidden"`
	// Customized is true when a system value was renamed, recoloured, described or hidden.
	Customized bool  `json:"customized"`
	Usage      int64 `json:"usage"`
}

// OptionSets is every vocabulary of one account.
type OptionSets map[string][]Option

type sysOption struct{ Key, Name, Color string }

// systemOptions are the built-in values. Seniority is read from the levels table instead.
var systemOptions = map[string][]sysOption{
	KindStatus: {
		{StatusDraft, "Draft", "#d97706"},
		{StatusReady, "Ready", "#16a34a"},
		{StatusArchived, "Archived", "#6b7280"},
	},
	KindDifficulty: {
		{"easy", "Easy", "#16a34a"},
		{"medium", "Medium", "#d97706"},
		{"hard", "Hard", "#dc2626"},
	},
	KindQuestionType: {
		{"conceptual", "Conceptual", "#2563eb"},
		{"practical", "Practical", "#0d9488"},
		{"debugging", "Debugging", "#dc2626"},
		{"problem_solving", "Problem solving", "#7c3aed"},
		{"system_design", "System design", "#4f46e5"},
		{"behavioral", "Behavioral", "#db2777"},
	},
	KindArchiveReason: {
		{"outdated", "Outdated", "#6b7280"},
		{"too_easy", "Too easy", "#d97706"},
		{"leaked", "Leaked", "#dc2626"},
		{"duplicate", "Duplicate", "#2563eb"},
		{"other", "Other", "#6b7280"},
	},
}

// seniorityColors colour the five system levels; an unknown system level stays uncoloured.
var seniorityColors = map[string]string{
	"intern": "#0d9488", "junior": "#16a34a", "mid": "#2563eb", "senior": "#7c3aed", "lead": "#db2777",
}

// customizable reports whether a kind's values can be hidden. A status is never hidden: it is a state, and
// hiding the state a question is in would make it invisible.
func canHide(kind string) bool { return kind != KindStatus }

// optionRow is one stored bank_options row.
type optionRow struct {
	Key         string
	IsCustom    bool
	Name        string
	Color       string
	Description *string
	Position    int
	Hidden      bool
}

func validKind(kind string) bool {
	for _, k := range OptionKinds {
		if k == kind {
			return true
		}
	}
	return false
}

// mergeOptions overlays the account's stored rows on the system values and returns one ordered list.
func mergeOptions(kind string, sys []sysOption, rows []optionRow) []Option {
	byKey := make(map[string]optionRow, len(rows))
	for _, r := range rows {
		byKey[r.Key] = r
	}
	out := make([]Option, 0, len(sys)+len(rows))
	seen := make(map[string]struct{}, len(sys))
	for i, so := range sys {
		seen[so.Key] = struct{}{}
		o := Option{Kind: kind, Key: so.Key, Name: so.Name, DefaultName: so.Name, Color: so.Color, DefaultColor: so.Color, System: true, Position: i * 10}
		if r, ok := byKey[so.Key]; ok && !r.IsCustom {
			o.Name = r.Name
			if r.Color != "" {
				o.Color = r.Color
			}
			o.Description = r.Description
			o.Position = r.Position
			o.Hidden = r.Hidden
			o.Customized = r.Name != so.Name || (r.Color != "" && r.Color != so.Color) ||
				(r.Description != nil && *r.Description != "") || r.Hidden
		}
		out = append(out, o)
	}
	for _, r := range rows {
		if _, isSys := seen[r.Key]; isSys || !r.IsCustom {
			continue
		}
		out = append(out, Option{Kind: kind, Key: r.Key, Name: r.Name, DefaultName: r.Name, Color: r.Color, DefaultColor: r.Color,
			Description: r.Description, Position: r.Position, Hidden: r.Hidden})
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Position != out[j].Position {
			return out[i].Position < out[j].Position
		}
		if out[i].System != out[j].System {
			return out[i].System
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	return out
}

// cleanOptionName trims and validates a display name.
func cleanOptionName(raw string) (string, error) {
	name := strings.TrimSpace(textsafe.Clean(raw))
	name = strings.Join(strings.Fields(name), " ")
	n := utf8.RuneCountInString(name)
	if n < 1 || n > maxOptionNameRunes {
		return "", invalid("name must be 1 to 40 characters")
	}
	for _, r := range name {
		if unicode.IsControl(r) {
			return "", invalid("name cannot contain control characters")
		}
	}
	return name, nil
}

// cleanOptionDescription returns nil for an empty description.
func cleanOptionDescription(raw *string) (*string, error) {
	if raw == nil {
		return nil, nil
	}
	d := strings.TrimSpace(textsafe.Clean(*raw))
	if utf8.RuneCountInString(d) > maxOptionDescRunes {
		return nil, invalid("description is limited to 200 characters")
	}
	if d == "" {
		return nil, nil
	}
	return &d, nil
}

// normalizeOptionColor accepts "" (use the default) or a hex colour and returns "" or lower-case #rrggbb.
func normalizeOptionColor(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", nil
	}
	m := hexColor.FindStringSubmatch(raw)
	if m == nil {
		return "", invalid("colour must be a hex colour such as #3366ff")
	}
	h := strings.ToLower(m[1])
	if len(h) == 3 {
		h = string([]byte{h[0], h[0], h[1], h[1], h[2], h[2]})
	}
	return "#" + h, nil
}

// slugKey derives a stable lower-case key from a display name: accents and Vietnamese marks are folded away.
func slugKey(name string) string {
	var b strings.Builder
	lastUnderscore := true
	for _, r := range norm.NFD.String(strings.ToLower(name)) {
		switch {
		case unicode.Is(unicode.Mn, r):
			continue
		case r == 'đ':
			r = 'd'
		}
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			lastUnderscore = false
			continue
		}
		if !lastUnderscore {
			b.WriteByte('_')
			lastUnderscore = true
		}
	}
	key := strings.Trim(b.String(), "_")
	if len(key) > maxOptionKeyLen {
		key = strings.TrimRight(key[:maxOptionKeyLen], "_")
	}
	if key == "" {
		key = "option"
	}
	return key
}

// uniqueKey appends _2, _3 ... until the key is free.
func uniqueKey(base string, taken map[string]struct{}) string {
	if _, used := taken[base]; !used {
		return base
	}
	for i := 2; ; i++ {
		suffix := "_" + strconv.Itoa(i)
		cut := base
		if len(cut)+len(suffix) > maxOptionKeyLen {
			cut = strings.TrimRight(cut[:maxOptionKeyLen-len(suffix)], "_")
		}
		cand := cut + suffix
		if _, used := taken[cand]; !used {
			return cand
		}
	}
}

// nameTaken reports whether another option of the list already shows this name (case-insensitive).
func nameTaken(list []Option, name, exceptKey string) bool {
	for _, o := range list {
		if o.Key != exceptKey && strings.EqualFold(o.Name, name) {
			return true
		}
	}
	return false
}

func duplicateName() error {
	return apperror.New(apperror.CodeQuestionBankLabelExists, "an item with this name already exists")
}

// planReorder returns the full key order after the client sent its list. Unknown or repeated keys are
// refused; keys the client did not know about (added in another tab) keep their place at the end.
func planReorder(current []Option, keys []string) ([]string, error) {
	known := make(map[string]struct{}, len(current))
	for _, o := range current {
		known[o.Key] = struct{}{}
	}
	seen := make(map[string]struct{}, len(keys))
	out := make([]string, 0, len(current))
	for _, k := range keys {
		if _, ok := known[k]; !ok {
			return nil, invalid("unknown option " + k)
		}
		if _, dup := seen[k]; dup {
			return nil, invalid("option " + k + " is listed twice")
		}
		seen[k] = struct{}{}
		out = append(out, k)
	}
	for _, o := range current {
		if _, ok := seen[o.Key]; !ok {
			out = append(out, o.Key)
		}
	}
	return out, nil
}

// keysOf returns the key set of a list; withHidden=false drops hidden values.
func keysOf(list []Option, withHidden bool) map[string]struct{} {
	out := make(map[string]struct{}, len(list))
	for _, o := range list {
		if o.Hidden && !withHidden {
			continue
		}
		out[o.Key] = struct{}{}
	}
	return out
}

// checkReplacement validates the value questions move to when a custom option is deleted. nil means clear.
func checkReplacement(kind, deleting string, replacement *string, list []Option) error {
	if replacement == nil || *replacement == "" {
		return nil
	}
	r := *replacement
	if r == deleting {
		return invalid("replacement must be a different value")
	}
	for _, o := range list {
		if o.Key != r {
			continue
		}
		if kind == KindStatus && o.System {
			return invalid("a question moves to another custom status, or back to automatic")
		}
		if o.Hidden {
			return invalid("replacement is hidden")
		}
		return nil
	}
	return invalid("unknown replacement " + r)
}

// descriptors turns a list into filter field options. Hidden values stay out of pickers.
func descriptors(list []Option) []FieldOption {
	out := make([]FieldOption, 0, len(list))
	for _, o := range list {
		if o.Hidden {
			continue
		}
		out = append(out, FieldOption{ID: o.Key, Label: o.Name, Color: o.Color})
	}
	return out
}

// byNameLookup resolves a typed value (an RQL literal) to a key by key, then by display name.
func byNameLookup(list []Option) func(string) (string, bool) {
	byKey := make(map[string]string, len(list))
	byName := make(map[string]string, len(list))
	for _, o := range list {
		byKey[strings.ToLower(o.Key)] = o.Key
		byName[strings.ToLower(o.Name)] = o.Key
	}
	return func(raw string) (string, bool) {
		l := strings.ToLower(strings.TrimSpace(raw))
		if k, ok := byKey[l]; ok {
			return k, true
		}
		k, ok := byName[l]
		return k, ok
	}
}
