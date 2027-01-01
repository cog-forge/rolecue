package service

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Technologies and domain knowledge come back from the model as plain names with no priority, so a JD's
// "Nice to have" section is read here instead. A name is preferred only when every place the JD mentions it
// is nice-to-have; anything else is left as it was.

// \b is ASCII only in Go, so a heading ends where the next character is not a letter.
const headEnd = `(?:$|[^\p{L}])`

var (
	headStart   = `(?i)^(?:#{1,6}|[-*•+]|\d+[.)])?\s*\**\s*`
	niceHeading = regexp.MustCompile(headStart + `(?:nice[- ]to[- ]haves?|good to have|preferred|bonus|pluses|a plus|plus points|optional|ưu tiên|điểm cộng|lợi thế)(?: points| qualifications| skills| requirements| experience)?\**\s*(?:\([^)]*\))?\s*(?:$|[:\-–—]\s*)`)
	niceInline  = regexp.MustCompile(`(?i)\b(?:(?:is|are|would be) (?:a (?:big |strong )?(?:plus|bonus)|nice to have)|(?:is|are) preferred|nice to have)\b|là (?:một )?(?:lợi thế|điểm cộng)`)
	sectionHead = regexp.MustCompile(headStart + `(?:required|requirements|must[- ]haves?|minimum|basic qualifications|responsibilities|qualifications|tech stack|what you|you will|about|benefits|we offer|yêu cầu|mô tả|quyền lợi|trách nhiệm)` + headEnd)
	// A sentence that also states a requirement is cut at its commas, so only the optional clause counts.
	mustWords   = regexp.MustCompile(`(?i)\b(?:must|required|requires?|need(?:s|ed)?)\b|bắt buộc|yêu cầu`)
	sentenceEnd = regexp.MustCompile(`[;.!?]\s+`)
)

// preferredNames returns, in lower case, the names the JD only mentions as nice to have.
func preferredNames(names []string, jd string) map[string]bool {
	preferred, other := splitByPriority(jd)
	found := map[string]bool{}
	for _, name := range names {
		key := strings.ToLower(strings.TrimSpace(name))
		if key != "" && mentions(preferred, key) && !mentions(other, key) {
			found[key] = true
		}
	}
	return found
}

// splitByPriority sorts the JD's text into what it calls nice to have and everything else.
func splitByPriority(jd string) (preferred, other string) {
	var nice, rest strings.Builder
	inNice, blank, bulleted := false, false, false
	for _, line := range strings.Split(strings.ToLower(jd), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			blank = true
			continue
		}
		bullet := strings.ContainsRune("-*•+", []rune(line)[0]) || unicode.IsDigit([]rune(line)[0])
		afterBlank := blank
		blank = false
		if at := niceHeading.FindStringIndex(line); at != nil {
			if tail := strings.TrimSpace(line[at[1]:]); tail != "" {
				nice.WriteString(tail + "\n")
				inNice = false
			} else {
				inNice, bulleted = true, false
			}
			continue
		}
		if inNice && (sectionHead.MatchString(line) || strings.HasSuffix(line, ":") || ((afterBlank || bulleted) && !bullet)) {
			inNice = false
		}
		bulleted = bulleted || (inNice && bullet)
		for _, sentence := range clauses(line) {
			if inNice || niceInline.MatchString(sentence) {
				nice.WriteString(sentence + "\n")
			} else {
				rest.WriteString(sentence + "\n")
			}
		}
	}
	return nice.String(), rest.String()
}

// clauses splits a line into sentences, and a sentence that mixes a requirement with an option at its commas.
func clauses(line string) []string {
	var out []string
	for _, sentence := range sentenceEnd.Split(line, -1) {
		if niceInline.MatchString(sentence) && mustWords.MatchString(sentence) {
			out = append(out, strings.Split(sentence, ", ")...)
			continue
		}
		out = append(out, sentence)
	}
	return out
}

// mentions reports whether name appears in text as a whole word, so "go" is not found in "google".
func mentions(text, name string) bool {
	for from := 0; ; {
		at := strings.Index(text[from:], name)
		if at < 0 {
			return false
		}
		start := from + at
		end := start + len(name)
		before, _ := utf8.DecodeLastRuneInString(text[:start])
		after, _ := utf8.DecodeRuneInString(text[end:])
		if !wordRune(before) && !wordRune(after) {
			return true
		}
		from = start + 1
	}
}

func wordRune(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }
