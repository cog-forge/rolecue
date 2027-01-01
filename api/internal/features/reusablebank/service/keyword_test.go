package service

import "testing"

// With the AI down, "ai" inside "explain" filed a sorting question under LLM & AI Systems.
func TestContainsKeywordMatchesWords(t *testing.T) {
	for text, want := range map[string]map[string]bool{
		"explain the details of data abstraction": {"ai": false, "data abstraction": true},
		"how does ai ranking work?":               {"ai": true},
		"restore a backup":                        {"rest": false},
		"design rest apis":                        {"rest": true, "api": true},
		"how do you handle indexing?":             {"index": false, "indexing": true},
		"add indexes to a query":                  {"query": true},
	} {
		for keyword, found := range want {
			if got := containsKeyword(text, keyword); got != found {
				t.Errorf("containsKeyword(%q, %q) = %v, want %v", text, keyword, got, found)
			}
		}
	}
}
