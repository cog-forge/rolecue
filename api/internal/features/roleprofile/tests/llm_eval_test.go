//go:build llm_eval

package tests

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
	"github.com/cog-forge/rolecue/api/internal/config"
	roleprofileprovider "github.com/cog-forge/rolecue/api/internal/features/roleprofile/provider"
	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
)

type evalCase struct {
	Name      string            `json:"name"`
	JD        string            `json:"jd"`
	Expected  map[string]string `json:"expected"`
	Seniority string            `json:"seniority"`
}

// TestLLMEval is opt-in (go test -tags llm_eval -run TestLLMEval -v ./internal/features/roleprofile/tests).
// It sends the synthetic English JDs in testdata/eval to the configured model and reports how many skills end up
// Unspecified, and how many of those the hand-labelled expectation says should carry a level. Use it before and
// after a prompt or validation change. Needs LLM_API_KEY; the key is never printed.
func TestLLMEval(t *testing.T) {
	raw, err := os.ReadFile("testdata/eval/jds.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []evalCase
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	cfg, err := config.Load("")
	if err != nil {
		t.Fatal("invalid configuration")
	}
	chatModel, err := ai.NewChatModel(context.Background(), cfg.LLM)
	if err != nil {
		t.Fatal("invalid LLM configuration; check provider, API key and model")
	}
	extractor, err := roleprofileprovider.New(chatModel)
	if err != nil {
		t.Fatal(err)
	}
	var skills, modelUnspecified, finalUnspecified, labelled, labelledExact, wronglyUnspecified int
	for _, c := range cases {
		ctx, cancel := context.WithTimeout(context.Background(), 2*cfg.LLM.Timeout+time.Second)
		jd, err := service.NormalizeInput(c.JD)
		if err != nil {
			cancel()
			t.Fatalf("%s: %v", c.Name, err)
		}
		candidate, err := extractor.Extract(ctx, jd)
		cancel()
		if err != nil {
			t.Errorf("%s: extraction failed", c.Name)
			continue
		}
		structured, err := service.ValidateCandidate(candidate)
		if err != nil {
			t.Errorf("%s: candidate rejected: %v", c.Name, err)
			continue
		}
		review := service.ReviewFromExtraction(structured)
		final := map[string]string{}
		for _, r := range review.Requirements {
			final[strings.ToLower(r.Name)] = r.Target
		}
		raw := map[string]string{}
		for _, s := range structured.Skills {
			raw[strings.ToLower(s.Name)] = s.Target
		}
		names := make([]string, 0, len(final))
		for n := range final {
			names = append(names, n)
		}
		sort.Strings(names)
		got := "none"
		if structured.SeniorityLevel != nil {
			got = string(*structured.SeniorityLevel)
		}
		fmt.Printf("\n== %s (seniority=%s)\n", c.Name, got)
		if c.Seniority != "" && c.Seniority != got {
			t.Errorf("%s: seniority = %s, want %s", c.Name, got, c.Seniority)
		}
		for _, n := range names {
			skills++
			if raw[n] == "" || raw[n] == "Unspecified" {
				modelUnspecified++
			}
			if final[n] == "Unspecified" {
				finalUnspecified++
			}
			want := "-"
			for key, level := range c.Expected {
				if strings.Contains(n, strings.ToLower(key)) || strings.Contains(strings.ToLower(key), n) {
					want = level
					labelled++
					if final[n] == level {
						labelledExact++
					}
					if final[n] == "Unspecified" && level != "Unspecified" {
						wronglyUnspecified++
					}
					break
				}
			}
			fmt.Printf("  %-28s model=%-12s final=%-12s want=%s\n", n, raw[n], final[n], want)
		}
	}
	fmt.Printf("\nskills=%d modelUnspecified=%d finalUnspecified=%d\n", skills, modelUnspecified, finalUnspecified)
	fmt.Printf("labelled=%d exactMatch=%d wronglyUnspecified=%d\n", labelled, labelledExact, wronglyUnspecified)
}

// TestLLMPDF reads PDFs with the model-backed parser (opt-in, same tag). PDF_EVAL_FILES is a colon-separated list.
func TestLLMPDF(t *testing.T) {
	files := os.Getenv("PDF_EVAL_FILES")
	if files == "" {
		t.Skip("set PDF_EVAL_FILES")
	}
	cfg, err := config.Load("")
	if err != nil {
		t.Fatal("invalid configuration")
	}
	// The same chain production uses: the JD task's providers that read images, then Poppler.
	route, err := ai.NewVisionRoute(context.Background(), cfg, config.TaskJD, 25*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	fmt.Println("chain:", strings.Join(route.Providers(), ", "))
	generate := func(ctx context.Context, messages []*schema.Message) (*schema.Message, error) {
		return ai.Run(ctx, route, func(ctx context.Context, m model.BaseChatModel) (*schema.Message, error) {
			return m.Generate(ctx, messages)
		})
	}
	parser, err := roleprofileprovider.NewAIPDFParser(generate, service.RenderPDFPages, service.PopplerParser{})
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range strings.Split(files, ":") {
		data, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		text, err := parser.Parse(context.Background(), data)
		if err != nil {
			fmt.Printf("\n== %s: ERROR %v\n", f, err)
			continue
		}
		fmt.Printf("\n== %s: %d chars\n%s\n", f, len(text), text)
	}
}
