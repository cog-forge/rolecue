package domain

import (
	"strings"
	"testing"
)

func words(n int, word string) string {
	return strings.TrimSpace(strings.Repeat(word+" ", n))
}

func TestSplit_ByHeadings(t *testing.T) {
	text := "# A\n\n" + words(200, "alpha") + "\n\n## B\n\n" + words(900, "bravo")
	got := Split("Handbook", text)
	if len(got) < 3 {
		t.Fatalf("passages = %d, want section A plus at least two for B", len(got))
	}
	if got[0].SectionTitle != "A" || strings.Contains(got[0].Content, "bravo") {
		t.Fatalf("first passage = %q / %q", got[0].SectionTitle, got[0].Content[:40])
	}
	for i, p := range got {
		if p.Ordinal != i+1 {
			t.Fatalf("passage %d has ordinal %d", i, p.Ordinal)
		}
		if len(p.Content) > MaxPassageChars {
			t.Fatalf("passage %d has %d chars", i, len(p.Content))
		}
		if want := "Handbook — " + p.SectionTitle + "\n"; !strings.HasPrefix(p.EmbedText, want) {
			t.Fatalf("passage %d embed text starts %q", i, p.EmbedText[:30])
		}
		if !strings.HasSuffix(p.EmbedText, p.Content) {
			t.Fatalf("passage %d embed text does not end with its content", i)
		}
	}
	for i := 1; i < len(got); i++ {
		prev, next := got[i-1], got[i]
		if prev.SectionTitle != "B" || next.SectionTitle != "B" {
			continue
		}
		if tail := prev.Content[len(prev.Content)-150:]; !strings.Contains(next.Content, tail) {
			t.Fatalf("passages %d and %d share less than 150 chars", i, i+1)
		}
	}
}

func TestSplit_NoHeadings(t *testing.T) {
	got := Split("Notes", words(3000, "charlie"))
	if len(got) < 2 {
		t.Fatalf("passages = %d", len(got))
	}
	for i, p := range got {
		if p.SectionTitle != "" || p.Ordinal != i+1 || !strings.HasPrefix(p.EmbedText, "Notes\n") {
			t.Fatalf("passage %d = %+v", i, p.SectionTitle)
		}
	}
}

func TestSplit_SkipsEmptySectionsAndBlankText(t *testing.T) {
	if got := Split("T", "   \n\n "); len(got) != 0 {
		t.Fatalf("blank text gave %d passages", len(got))
	}
	got := Split("T", "# Empty\n\n# Full\n\nThe team ships weekly.")
	if len(got) != 1 || got[0].SectionTitle != "Full" || got[0].Content != "The team ships weekly." {
		t.Fatalf("%+v", got)
	}
}

func TestSplit_KeepsParagraphs(t *testing.T) {
	got := Split("T", "# S\n\nFirst paragraph.\n\nSecond paragraph.")
	if len(got) != 1 || got[0].Content != "First paragraph.\n\nSecond paragraph." {
		t.Fatalf("%q", got[0].Content)
	}
}

func TestLooksScanned(t *testing.T) {
	if !LooksScanned("ab", 3) {
		t.Fatal("2 characters over 3 pages is a scan")
	}
	if LooksScanned(strings.Repeat("x", 400), 2) {
		t.Fatal("200 characters a page is text")
	}
	if !LooksScanned(strings.Repeat(" \n", 500)+"abc", 1) {
		t.Fatal("whitespace does not count as text")
	}
	if LooksScanned(strings.Repeat("y", 150), 0) {
		t.Fatal("unknown page count counts as one page")
	}
}
