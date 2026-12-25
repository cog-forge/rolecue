package provider

import (
	"strings"
	"testing"
)

// The interview is held in English and speech recognition only listens for English, so no note or job
// description may switch the language of the bank.
func TestEveryQuestionPromptFixesTheLanguageToEnglish(t *testing.T) {
	for name, prompt := range map[string]string{
		"question only": generationInstruction, "grading": gradingInstruction, "roadmap topics": topicGradingInstruction,
	} {
		if !strings.Contains(prompt, "in English") || !strings.Contains(prompt, "asks for another language") {
			t.Errorf("the %s prompt does not fix the language to English", name)
		}
	}
}
