package textsafe

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// Meaningful reports whether a name or a sentence a person typed can say anything: at least min characters,
// one of them a letter. It judges no language; it only refuses ".", "1" and "!@#$".
func Meaningful(value string, min int) bool {
	value = strings.TrimSpace(value)
	return utf8.RuneCountInString(value) >= min && strings.IndexFunc(value, unicode.IsLetter) >= 0
}

// MinReasonRunes is the shortest reason a person can act on; "." told the other side nothing.
const MinReasonRunes = 5
