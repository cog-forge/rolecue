package domain

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Passage sizes. Tokens are estimated as characters / 4: about 300 to 500 tokens a passage, with a 50-token
// overlap between consecutive passages of one section so a sentence cut at a boundary is whole in one of them.
const (
	MaxPassageChars     = 2000
	OverlapPassageChars = 200
	// MinCharsPerPage is the scan rule: a PDF averaging fewer extracted characters per page is a scan.
	MinCharsPerPage = 100
)

// PassageDraft is a passage before it is embedded. EmbedText is what gets embedded and indexed: the document
// title and section heading in front of the content, so a passage that never names its topic still matches.
type PassageDraft struct {
	Ordinal      int
	SectionTitle string
	Content      string
	EmbedText    string
}

var headingLine = regexp.MustCompile(`^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$`)

type section struct {
	title string
	body  strings.Builder
}

// Split cuts a document's text into passages by Markdown headings (DOCX extraction writes Word headings the same
// way; PDF and plain text usually have none and form one section), then by size within a section.
func Split(title, text string) []PassageDraft {
	sections := []*section{{}}
	for line := range strings.SplitSeq(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		if m := headingLine.FindStringSubmatch(line); m != nil {
			sections = append(sections, &section{title: strings.TrimSpace(m[1])})
			continue
		}
		cur := sections[len(sections)-1]
		cur.body.WriteString(line)
		cur.body.WriteByte('\n')
	}
	var out []PassageDraft
	for _, s := range sections {
		body := normaliseParagraphs(s.body.String())
		if body == "" {
			continue
		}
		for _, content := range chunk(body) {
			prefix := title + "\n"
			if s.title != "" {
				prefix = title + " — " + s.title + "\n"
			}
			out = append(out, PassageDraft{Ordinal: len(out) + 1, SectionTitle: s.title, Content: content, EmbedText: prefix + content})
		}
	}
	return out
}

var blankLines = regexp.MustCompile(`\n\s*\n+`)

// normaliseParagraphs trims the text and keeps one blank line between paragraphs.
func normaliseParagraphs(text string) string {
	return strings.TrimSpace(blankLines.ReplaceAllString(strings.TrimSpace(text), "\n\n"))
}

var wordWithSpace = regexp.MustCompile(`\S+\s*`)

// chunk packs whole words into passages of at most MaxPassageChars. Each passage after the first starts with the
// last OverlapPassageChars or so of the one before. A single word longer than a passage is cut.
func chunk(body string) []string {
	if len(body) <= MaxPassageChars {
		return []string{body}
	}
	words := wordWithSpace.FindAllString(body, -1)
	var out []string
	start := 0
	for start < len(words) {
		end, size := start, 0
		for end < len(words) && size+len(strings.TrimRightFunc(words[end], unicode.IsSpace)) <= MaxPassageChars {
			size += len(words[end])
			end++
		}
		if end == start { // one word longer than a passage
			w := words[start]
			cut := MaxPassageChars
			for cut > 0 && !utf8.RuneStart(w[cut]) {
				cut--
			}
			out = append(out, w[:cut])
			words[start] = w[cut:]
			continue
		}
		out = append(out, strings.TrimSpace(strings.Join(words[start:end], "")))
		if end == len(words) {
			break
		}
		next, back := end, 0
		for next > start+1 && back < OverlapPassageChars {
			next--
			back += len(words[next])
		}
		start = next
	}
	return out
}

// LooksScanned reports whether extracted text is too thin to be a real text layer: fewer than MinCharsPerPage
// visible characters per page on average. An unknown page count counts as one page.
func LooksScanned(text string, pages int) bool {
	if pages < 1 {
		pages = 1
	}
	visible := 0
	for _, r := range text {
		if !unicode.IsSpace(r) {
			visible++
		}
	}
	return visible < MinCharsPerPage*pages
}
