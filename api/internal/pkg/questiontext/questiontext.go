// Package questiontext provides pure, deterministic text canonicalization, SHA-256 hashing,
// tokenization, lexical Jaccard near-duplicate matching, tag normalization, and SQL ILIKE
// escaping shared by the private reusable Question Bank and per-posting Interview Questions.
package questiontext

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
)

const (
	// StemRunes is the crude prefix stem length used for search_tokens and Jaccard matching.
	StemRunes = 6
	// MinSharedTokens is the minimum overlapping informative token stems for standard questions.
	MinSharedTokens = 3
	// DefaultNearDupThreshold is the Jaccard similarity floor for standard questions.
	DefaultNearDupThreshold = 0.70
	// ShortQuestionThreshold is the stricter Jaccard floor when either question has fewer than 3 tokens.
	ShortQuestionThreshold = 0.80

	// MaxTags is the maximum number of tags allowed on a reusable question.
	MaxTags = 10
	// MaxTagRunes is the maximum rune length of a single normalized tag.
	MaxTagRunes = 32
	// maxRawTags bounds raw input slice length before deduplication.
	maxRawTags = 50
)

var (
	ErrTagInvalid  = errors.New("invalid tag")
	ErrTooManyTags = errors.New("too many tags")
	ErrTagUnsafe   = errors.New("tag contains unsafe instructions")
	likeEscaper    = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
)

// stopWords matches the informative-token stopword list used by question generation (KAN-384).
var stopWords = func() map[string]struct{} {
	words := strings.Fields(`a an the and or but nor of in on at to for from by with without into onto over under
		about as than then so if else is are was were be been being am do does did done doing have has had having
		can could will would shall should may might must i you your yours we our they their them it its this that
		these those there here what which who whom whose how why when where while me my some any each every all
		both either neither not no yes vs versus between among use uses using used instead rather prefer
		explain describe describes difference differences different differ differs compare comparing tell walk
		through give example examples choose pick decide approach way ways situation situations scenario
		scenarios case cases would like good better best typical typically usually common commonly`)
	set := make(map[string]struct{}, len(words))
	for _, w := range words {
		set[w] = struct{}{}
	}
	return set
}()

// Canonicalize turns raw question text into a stable canonical form for exact deduplication:
// sanitize -> lowercase -> collapse whitespace -> trim outer matching quotes and trailing
// sentence punctuation (?.!:;) ONLY. Internal technical symbols such as C++, C#, .NET, and
// Node.js are preserved.
func Canonicalize(raw string) string {
	s := textsafe.SanitizeOutput(raw)
	s = strings.ToLower(s)
	s = strings.Join(strings.Fields(s), " ")
	for {
		prev := s
		s = stripOuterMatchingQuotes(s)
		s = strings.TrimRight(s, "?.!:; ")
		s = strings.TrimSpace(s)
		if s == prev {
			break
		}
	}
	return s
}

func stripOuterMatchingQuotes(s string) string {
	for {
		s = strings.TrimSpace(s)
		if len(s) < 2 {
			return s
		}
		if (s[0] == '"' && s[len(s)-1] == '"') || (s[0] == '\'' && s[len(s)-1] == '\'') {
			s = s[1 : len(s)-1]
			continue
		}
		return s
	}
}

// NormalizedHash returns the 64-character lowercase hex SHA-256 digest of Canonicalize(raw).
func NormalizedHash(raw string) string {
	sum := sha256.Sum256([]byte(Canonicalize(raw)))
	return fmt.Sprintf("%x", sum)
}

// Tokens extracts informative, lowercased, stopword-filtered, prefix-stemmed tokens from text.
func Tokens(raw string) map[string]struct{} {
	cleaned := strings.ToLower(textsafe.Clean(raw))
	out := make(map[string]struct{})
	for _, word := range strings.FieldsFunc(cleaned, func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r)
	}) {
		if _, stop := stopWords[word]; stop {
			continue
		}
		if runes := []rune(word); len(runes) > StemRunes {
			word = string(runes[:StemRunes])
		}
		out[word] = struct{}{}
	}
	return out
}

// SortedTokens returns the deterministic, sorted slice of informative token stems (never nil).
func SortedTokens(raw string) []string {
	set := Tokens(raw)
	out := make([]string, 0, len(set))
	for tok := range set {
		out = append(out, tok)
	}
	slices.Sort(out)
	return out
}

// TokenSet converts a precomputed token slice (e.g. stored search_tokens) into a set.
func TokenSet(tokens []string) map[string]struct{} {
	out := make(map[string]struct{}, len(tokens))
	for _, tok := range tokens {
		if tok != "" {
			out[tok] = struct{}{}
		}
	}
	return out
}

// SharedTokens returns the number of tokens present in both sets.
func SharedTokens(a, b map[string]struct{}) int {
	if len(b) < len(a) {
		a, b = b, a
	}
	shared := 0
	for tok := range a {
		if _, ok := b[tok]; ok {
			shared++
		}
	}
	return shared
}

// Similarity returns the Jaccard similarity of two token sets; two empty sets return 0.
func Similarity(a, b map[string]struct{}) float64 {
	shared := SharedTokens(a, b)
	union := len(a) + len(b) - shared
	if union == 0 {
		return 0
	}
	return float64(shared) / float64(union)
}

// NearDuplicate reports whether two token sets are near duplicates and returns their Jaccard score.
// Standard questions require at least 3 shared tokens and similarity >= threshold (default 0.70).
// Short questions where min(len(a), len(b)) < 3 use minShared = min(len(a), len(b)) and require
// similarity >= max(threshold, 0.80).
func NearDuplicate(a, b map[string]struct{}, threshold float64) (bool, float64) {
	if threshold <= 0 {
		threshold = DefaultNearDupThreshold
	}
	minLen := min(len(a), len(b))
	if minLen == 0 {
		return false, 0
	}
	shared := SharedTokens(a, b)
	score := Similarity(a, b)
	minShared := MinSharedTokens
	effective := threshold
	if minLen < MinSharedTokens {
		minShared = minLen
		if effective < ShortQuestionThreshold {
			effective = ShortQuestionThreshold
		}
	}
	return shared >= minShared && score >= effective, score
}

// NormalizeTags cleans, lowercases, collapses whitespace, validates bounds (1..32 runes, max 10),
// rejects prompt-injection patterns, and deduplicates tags preserving first-seen order.
// Always returns a non-nil slice.
func NormalizeTags(raw []string) ([]string, error) {
	if len(raw) > maxRawTags {
		return nil, ErrTooManyTags
	}
	out := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, entry := range raw {
		if !utf8.ValidString(entry) || strings.ContainsRune(entry, 0) {
			return nil, ErrTagInvalid
		}
		cleaned := strings.ToLower(strings.Join(strings.Fields(textsafe.Clean(entry)), " "))
		n := utf8.RuneCountInString(cleaned)
		if n < 1 || n > MaxTagRunes {
			return nil, ErrTagInvalid
		}
		if textsafe.LooksLikeInjection(cleaned) {
			return nil, ErrTagUnsafe
		}
		if _, dup := seen[cleaned]; dup {
			continue
		}
		seen[cleaned] = struct{}{}
		out = append(out, cleaned)
		if len(out) > MaxTags {
			return nil, ErrTooManyTags
		}
	}
	return out, nil
}

// MergeTags union-merges already-normalized existing and incoming tags, preserving order and
// capping the result at MaxTags.
func MergeTags(existing, incoming []string) []string {
	out := make([]string, 0, min(len(existing)+len(incoming), MaxTags))
	seen := make(map[string]struct{}, MaxTags)
	for _, list := range [][]string{existing, incoming} {
		for _, tag := range list {
			if tag == "" {
				continue
			}
			if _, ok := seen[tag]; ok {
				continue
			}
			if len(out) >= MaxTags {
				return out
			}
			seen[tag] = struct{}{}
			out = append(out, tag)
		}
	}
	return out
}

// EscapeLike escapes PostgreSQL ILIKE wildcards (\, %, _) using backslash escape.
func EscapeLike(s string) string {
	return likeEscaper.Replace(s)
}
