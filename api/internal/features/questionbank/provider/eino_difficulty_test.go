package provider

import (
	"context"
	"strings"
	"testing"

	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/google/uuid"
)

func TestGradingPromptsAskForADifficultyPerQuestion(t *testing.T) {
	topic := domain.RoadmapTopic{ID: uuid.New(), Title: "Concurrency", Quota: 2}
	for name, in := range map[string]domain.GenerationInput{
		"posting": gradingInput(),
		"roadmap": func() domain.GenerationInput {
			in := gradingInput()
			in.Topics = []domain.RoadmapTopic{topic}
			return in
		}(),
	} {
		t.Run(name, func(t *testing.T) {
			f := &fakeChatModel{fn: func(_ context.Context, messages []*schema.Message, _ ...model.Option) (*schema.Message, error) {
				system := messages[0].Content
				for _, want := range []string{`"difficulty":"easy|medium|hard"`, "Spread the questions over all three steps", "Do not put scoring criteria, weights, the difficulty"} {
					if !strings.Contains(system, want) {
						t.Errorf("system prompt is missing %q", want)
					}
				}
				if strings.Contains(system, "%!") {
					t.Error("the prompt has a broken format verb")
				}
				return schema.AssistantMessage(`{"questions":[]}`, nil), nil
			}}
			if _, err := adapter(t, f).Generate(context.Background(), in, 2); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestDecodeReadsTheDifficultyAndDefaultsToMedium(t *testing.T) {
	content := `{"questions":[
		{"question":"Q1?","difficulty":"hard","rubric_id":null,"expected_answer":"a"},
		{"question":"Q2?","difficulty":" Easy ","rubric_id":null,"expected_answer":"a"},
		{"question":"Q3?","rubric_id":null,"expected_answer":"a"},
		{"question":"Q4?","difficulty":"expert","rubric_id":null,"expected_answer":"a"}]}`
	candidate, err := decodeCandidate(content, true, promptIDs{})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{domain.DifficultyHard, domain.DifficultyEasy, domain.DifficultyMedium, domain.DifficultyMedium}
	for i, q := range candidate.Questions {
		if q.Difficulty != want[i] {
			t.Errorf("question %d difficulty = %q, want %q", i+1, q.Difficulty, want[i])
		}
	}
	if _, err := decodeCandidate(`{"questions":[{"question":"Q?","difficulty":3,"rubric_id":null,"expected_answer":"a"}]}`, true, promptIDs{}); err == nil {
		t.Fatal("a non-string difficulty was accepted")
	}
}
