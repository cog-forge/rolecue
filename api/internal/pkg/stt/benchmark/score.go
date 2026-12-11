// Package benchmark measures recognition output against a fixed corpus.
package benchmark

import (
	"strings"
	"unicode"
)

type WordCounts struct {
	Substitutions, Deletions, Insertions, Reference int
}

func (c WordCounts) errors() int { return c.Substitutions + c.Deletions + c.Insertions }

func (c WordCounts) wer() float64 { return 100 * float64(c.errors()) / float64(c.Reference) }

func (c *WordCounts) add(other WordCounts) {
	c.Substitutions += other.Substitutions
	c.Deletions += other.Deletions
	c.Insertions += other.Insertions
	c.Reference += other.Reference
}

func words(text string) []string {
	return strings.FieldsFunc(strings.ToLower(text), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsNumber(r)
	})
}

// align minimizes word edit distance. Ties prefer a diagonal move, then a deletion, then an insertion.
// The match positions let us check a marked term against the same alignment used to compute WER.
func align(reference, hypothesis []string) (WordCounts, []int) {
	distance := make([][]int, len(reference)+1)
	for i := range distance {
		distance[i] = make([]int, len(hypothesis)+1)
		distance[i][0] = i
	}
	for j := 1; j <= len(hypothesis); j++ {
		distance[0][j] = j
	}
	for i, original := range reference {
		for j, heard := range hypothesis {
			cost := 0
			if original != heard {
				cost = 1
			}
			distance[i+1][j+1] = min(distance[i][j]+cost, distance[i][j+1]+1, distance[i+1][j]+1)
		}
	}

	counts := WordCounts{Reference: len(reference)}
	matches := make([]int, len(reference))
	for i := range matches {
		matches[i] = -1
	}
	for i, j := len(reference), len(hypothesis); i > 0 || j > 0; {
		switch {
		case i > 0 && j > 0 && reference[i-1] == hypothesis[j-1]:
			matches[i-1] = j - 1
			i--
			j--
		case i > 0 && j > 0 && distance[i][j] == distance[i-1][j-1]+1:
			counts.Substitutions++
			i--
			j--
		case i > 0 && distance[i][j] == distance[i-1][j]+1:
			counts.Deletions++
			i--
		default:
			counts.Insertions++
			j--
		}
	}
	return counts, matches
}

type termSpan struct{ start, length int }

func spans(reference, term []string) []termSpan {
	var found []termSpan
	for start := 0; start+len(term) <= len(reference); start++ {
		matches := true
		for i, token := range term {
			matches = matches && token == reference[start+i]
		}
		if matches {
			found = append(found, termSpan{start, len(term)})
		}
	}
	return found
}

func termErrors(marked []termSpan, matches []int) int {
	var wrong int
	for _, term := range marked {
		first := matches[term.start]
		correct := first >= 0
		for offset := 1; offset < term.length; offset++ {
			correct = correct && matches[term.start+offset] == first+offset
		}
		if !correct {
			wrong++
		}
	}
	return wrong
}
