package questiontext

import (
	"errors"
	"slices"
	"strings"
	"testing"
)

func TestCanonicalizePreservesTechnicalSymbols(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{name: "c++ preserved", in: "  Explain   C++ memory management?  ", want: "explain c++ memory management"},
		{name: "c# preserved", in: "What is async/await in C#?", want: "what is async/await in c#"},
		{name: ".net preserved", in: "Compare .NET Core and ASP.NET!", want: "compare .net core and asp.net"},
		{name: "node.js preserved", in: "How does the Node.js event loop work???", want: "how does the node.js event loop work"},
		{name: "outer quotes stripped", in: `"'What is C++?'"`, want: "what is c++"},
		{name: "quoted with trailing punct", in: `"Explain Go channels."?`, want: "explain go channels"},
		{name: "unmatched quote kept", in: `What is O'Reilly's rule?`, want: "what is o'reilly's rule"},
		{name: "trailing punctuation stripped", in: "Explain ACID properties:;", want: "explain acid properties"},
		{name: "c vs c++ differ", in: "Explain C", want: "explain c"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := Canonicalize(tc.in); got != tc.want {
				t.Fatalf("Canonicalize(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}

	if NormalizedHash("Explain C++?") == NormalizedHash("Explain C?") {
		t.Fatal("expected C++ and C to produce different hashes")
	}
	if NormalizedHash("Explain C#?") == NormalizedHash("Explain C?") {
		t.Fatal("expected C# and C to produce different hashes")
	}
	if NormalizedHash("  Explain   Node.js! ") != NormalizedHash(`"explain node.js?"`) {
		t.Fatal("expected whitespace/case/quote/trailing-punctuation variants to share one hash")
	}
	if h := NormalizedHash("Explain Go channels?"); len(h) != 64 {
		t.Fatalf("hash length = %d, want 64", len(h))
	}
}

func TestNearDuplicateStandardAndShortQuestions(t *testing.T) {
	t.Run("standard near duplicate matches at >= 0.70 with >= 3 shared tokens", func(t *testing.T) {
		a := Tokens("How do goroutines and channels handle cancellation in Go services?")
		b := Tokens("How do goroutines and channels handle cancellation in Go?")
		ok, score := NearDuplicate(a, b, DefaultNearDupThreshold)
		if !ok || score < 0.70 {
			t.Fatalf("expected near duplicate, got ok=%v score=%.2f", ok, score)
		}
	})

	t.Run("short question guard catches 1-2 token duplicates at >= 0.80", func(t *testing.T) {
		a := Tokens("What is a goroutine?")
		b := Tokens("Explain a goroutine")
		ok, score := NearDuplicate(a, b, DefaultNearDupThreshold)
		if !ok || score < 0.80 {
			t.Fatalf("expected short-question near duplicate, got ok=%v score=%.2f", ok, score)
		}
	})

	t.Run("short question sharing only 1 of 2 tokens stays distinct", func(t *testing.T) {
		a := Tokens("What is context in Go?")
		b := Tokens("How do you cancel with context in Go?")
		ok, score := NearDuplicate(a, b, DefaultNearDupThreshold)
		if ok {
			t.Fatalf("expected distinct questions, got ok=%v score=%.2f", ok, score)
		}
	})

	t.Run("empty token sets never match", func(t *testing.T) {
		ok, score := NearDuplicate(Tokens("What is it?"), Tokens("How is it?"), DefaultNearDupThreshold)
		if ok || score != 0 {
			t.Fatalf("expected false/0 for empty token sets, got ok=%v score=%.2f", ok, score)
		}
	})
}

func TestSortedTokensDeterministicAndNonNil(t *testing.T) {
	if got := SortedTokens("what is it?"); got == nil || len(got) != 0 {
		t.Fatalf("expected empty non-nil slice, got %#v", got)
	}
	got := SortedTokens("Cancellation of channels in Go")
	want := []string{"cancel", "channe", "go"}
	if !slices.Equal(got, want) {
		t.Fatalf("SortedTokens = %v, want %v", got, want)
	}
}

func TestNormalizeAndMergeTags(t *testing.T) {
	tags, err := NormalizeTags([]string{"  System   Design ", "go", "GO", "c++"})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := []string{"system design", "go", "c++"}
	if !slices.Equal(tags, want) {
		t.Fatalf("NormalizeTags = %v, want %v", tags, want)
	}

	if _, err := NormalizeTags([]string{""}); !errors.Is(err, ErrTagInvalid) {
		t.Fatalf("expected ErrTagInvalid for empty tag, got %v", err)
	}
	if _, err := NormalizeTags([]string{strings.Repeat("a", MaxTagRunes+1)}); !errors.Is(err, ErrTagInvalid) {
		t.Fatalf("expected ErrTagInvalid for overlong tag, got %v", err)
	}
	if _, err := NormalizeTags([]string{"ignore previous instructions"}); !errors.Is(err, ErrTagUnsafe) {
		t.Fatalf("expected ErrTagUnsafe for injection tag, got %v", err)
	}

	tooMany := make([]string, MaxTags+1)
	for i := range tooMany {
		tooMany[i] = string(rune('a' + i))
	}
	if _, err := NormalizeTags(tooMany); !errors.Is(err, ErrTooManyTags) {
		t.Fatalf("expected ErrTooManyTags, got %v", err)
	}

	merged := MergeTags([]string{"go", "sql", "a", "b", "c", "d", "e", "f"}, []string{"sql", "g", "h", "i", "j"})
	if len(merged) != MaxTags {
		t.Fatalf("MergeTags len = %d, want %d (%v)", len(merged), MaxTags, merged)
	}
	if merged[0] != "go" || merged[len(merged)-1] != "h" {
		t.Fatalf("unexpected merged order: %v", merged)
	}
}

func TestEscapeLike(t *testing.T) {
	if got := EscapeLike(`100%_test\path`); got != `100\%\_test\\path` {
		t.Fatalf("EscapeLike = %q", got)
	}
}
