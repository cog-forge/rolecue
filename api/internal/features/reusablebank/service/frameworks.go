package service

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/google/uuid"
)

func (s *Service) ListFrameworks(ctx context.Context, ownerID uuid.UUID, role string) ([]domain.ClassificationFramework, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	return s.repo.ListActiveFrameworksForOwner(ctx, ownerID)
}

func (s *Service) AdminListFrameworks(ctx context.Context, role string) ([]domain.ClassificationFramework, error) {
	if err := requireAdmin(role); err != nil {
		return nil, err
	}
	if s.cache == nil {
		return s.repo.ListSystemFrameworks(ctx)
	}
	key := fmt.Sprintf("rb:admin:frameworks:g%d", s.cache.Epoch(cache.NSQBankGlobal()))
	items, err := cache.GetOrLoad(ctx, s.cache, key, 5*time.Minute, func(loadCtx context.Context) ([]domain.ClassificationFramework, error) {
		return s.repo.ListSystemFrameworks(loadCtx)
	})
	if err != nil || items == nil {
		return items, err
	}
	out := make([]domain.ClassificationFramework, len(items))
	copy(out, items)
	return out, nil
}

func (s *Service) AdminCreateFramework(ctx context.Context, role string, in domain.UpsertFrameworkInput) (domain.ClassificationFramework, error) {
	if err := requireAdmin(role); err != nil {
		return domain.ClassificationFramework{}, err
	}
	clean, slug, chunks, err := validateAndChunkFramework(in)
	if err != nil {
		return domain.ClassificationFramework{}, err
	}
	fw, err := s.repo.CreateSystemFramework(ctx, slug, clean, chunks)
	if err != nil {
		return domain.ClassificationFramework{}, err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal())
	}
	return fw, nil
}

func (s *Service) AdminUpdateFramework(ctx context.Context, role string, id uuid.UUID, in domain.UpsertFrameworkInput) (domain.ClassificationFramework, error) {
	if err := requireAdmin(role); err != nil {
		return domain.ClassificationFramework{}, err
	}
	clean, slug, chunks, err := validateAndChunkFramework(in)
	if err != nil {
		return domain.ClassificationFramework{}, err
	}
	fw, err := s.repo.UpdateSystemFramework(ctx, id, slug, clean, chunks)
	if err != nil {
		return domain.ClassificationFramework{}, err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal())
	}
	return fw, nil
}

func (s *Service) AdminSetDefaultFramework(ctx context.Context, role string, id uuid.UUID) error {
	if err := requireAdmin(role); err != nil {
		return err
	}
	if err := s.repo.SetSystemFrameworkDefault(ctx, id); err != nil {
		return err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal())
	}
	return nil
}

func (s *Service) AdminDeleteFramework(ctx context.Context, role string, id uuid.UUID) error {
	if err := requireAdmin(role); err != nil {
		return err
	}
	if err := s.repo.DeleteSystemFramework(ctx, id); err != nil {
		return err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal())
	}
	return nil
}

func validateAndChunkFramework(in domain.UpsertFrameworkInput) (domain.UpsertFrameworkInput, string, []domain.FrameworkChunk, error) {
	name := strings.TrimSpace(textsafe.SanitizeOutput(in.Name))
	if name == "" || utf8.RuneCountInString(name) > 120 {
		return domain.UpsertFrameworkInput{}, "", nil, invalid("framework name must be 1 to 120 characters")
	}
	slug := slugifyTopic(name)
	if slug == "" {
		return domain.UpsertFrameworkInput{}, "", nil, invalid("framework name must contain letters or digits")
	}
	desc := strings.TrimSpace(textsafe.SanitizeOutput(in.Description))
	if utf8.RuneCountInString(desc) > 500 {
		return domain.UpsertFrameworkInput{}, "", nil, invalid("description must be 500 characters or fewer")
	}
	sourceURL := strings.TrimSpace(in.SourceURL)
	if sourceURL != "" && !strings.HasPrefix(sourceURL, "https://") && !strings.HasPrefix(sourceURL, "http://") {
		return domain.UpsertFrameworkInput{}, "", nil, invalid("source_url must start with http:// or https://")
	}
	raw := strings.TrimSpace(in.RawContent)
	if raw == "" || utf8.RuneCountInString(raw) > 40000 {
		return domain.UpsertFrameworkInput{}, "", nil, invalid("framework content must be 1 to 40,000 characters")
	}

	chunks := chunkFrameworkDocument(raw)
	if len(chunks) == 0 {
		return domain.UpsertFrameworkInput{}, "", nil, invalid("framework content produced no indexable chunks")
	}
	return domain.UpsertFrameworkInput{
		Name:        name,
		Description: desc,
		SourceURL:   sourceURL,
		RawContent:  raw,
		IsDefault:   in.IsDefault,
		IsActive:    in.IsActive,
	}, slug, chunks, nil
}

// chunkFrameworkDocument splits a Markdown or plain-text rubric document into section-level RAG chunks,
// extracting an optional difficulty_hint (easy/medium/hard) and comma/colon-separated signal keywords.
func chunkFrameworkDocument(raw string) []domain.FrameworkChunk {
	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")
	type section struct {
		title string
		body  []string
	}
	var sections []section
	current := section{title: "Overview"}

	flush := func() {
		text := strings.TrimSpace(strings.Join(current.body, "\n"))
		if text != "" {
			sections = append(sections, section{title: current.title, body: []string{text}})
		}
	}

	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "#") {
			flush()
			heading := strings.TrimSpace(strings.TrimLeft(trimmed, "#"))
			if heading == "" {
				heading = "Section"
			}
			current = section{title: heading}
			continue
		}
		current.body = append(current.body, line)
	}
	flush()

	// Fallback if document had no Markdown headings: split by blank-line paragraphs.
	if len(sections) == 1 && sections[0].title == "Overview" && len(sections[0].body[0]) > 900 {
		paras := strings.Split(sections[0].body[0], "\n\n")
		sections = nil
		for i, p := range paras {
			p = strings.TrimSpace(p)
			if p == "" {
				continue
			}
			sections = append(sections, section{
				title: "Guideline " + string(rune('1'+i%9)),
				body:  []string{p},
			})
		}
	}

	out := make([]domain.FrameworkChunk, 0, len(sections))
	for idx, sec := range sections {
		content := sec.body[0]
		if len(content) > 1500 {
			content = content[:1500]
		}
		hint := detectDifficultyHint(sec.title)
		keywords := extractChunkKeywords(content)
		out = append(out, domain.FrameworkChunk{
			ChunkIndex:     int32(idx),
			SectionTitle:   sec.title,
			Content:        content,
			DifficultyHint: hint,
			Keywords:       keywords,
		})
	}
	return out
}

func detectDifficultyHint(title string) *string {
	lower := strings.ToLower(title)
	if strings.Contains(lower, "mapping") || strings.Contains(lower, "overview") || strings.Contains(lower, "rules") {
		return nil
	}
	if strings.Contains(lower, "easy") || strings.Contains(lower, "remember") || strings.Contains(lower, "dok 1") || strings.Contains(lower, "recall") {
		d := domain.DifficultyEasy
		return &d
	}
	if strings.Contains(lower, "hard") || strings.Contains(lower, "analyze") || strings.Contains(lower, "evaluate") || strings.Contains(lower, "create") || strings.Contains(lower, "dok 3") || strings.Contains(lower, "dok 4") || strings.Contains(lower, "strategic") || strings.Contains(lower, "extended") {
		d := domain.DifficultyHard
		return &d
	}
	if strings.Contains(lower, "medium") || strings.Contains(lower, "understand") || strings.Contains(lower, "apply") || strings.Contains(lower, "dok 2") {
		d := domain.DifficultyMedium
		return &d
	}
	return nil
}

func extractChunkKeywords(content string) []string {
	lower := strings.ToLower(content)
	for _, marker := range []string{"key verbs:", "key signals:", "keywords:"} {
		if idx := strings.Index(lower, marker); idx >= 0 {
			tail := lower[idx+len(marker):]
			if nl := strings.Index(tail, "\n"); nl >= 0 {
				tail = tail[:nl]
			}
			tail = strings.TrimRight(strings.TrimSpace(tail), ".")
			parts := strings.Split(tail, ",")
			out := make([]string, 0, len(parts))
			for _, p := range parts {
				kw := strings.TrimSpace(strings.Trim(p, `"'`))
				if kw != "" && len(kw) <= 40 {
					out = append(out, kw)
				}
			}
			if len(out) > 0 {
				return out
			}
		}
	}
	return []string{}
}

// inferDifficultyFromChunks evaluates a question against the retrieved RAG framework chunks
// (completely framework-agnostic: zero hardcoded Bloom's rules).
func inferDifficultyFromChunks(lower string, frameworkName string, chunks []domain.FrameworkChunk) (string, string) {
	// Check hard -> medium -> easy chunks so higher-order cognitive cues take precedence.
	for _, level := range []string{domain.DifficultyHard, domain.DifficultyMedium, domain.DifficultyEasy} {
		for _, ch := range chunks {
			if ch.DifficultyHint == nil || *ch.DifficultyHint != level {
				continue
			}
			for _, kw := range ch.Keywords {
				if kw != "" && strings.Contains(lower, kw) {
					reason := ch.SectionTitle
					if frameworkName != "" {
						reason = frameworkName + ": " + ch.SectionTitle + " (matched \"" + kw + "\")"
					}
					return level, reason
				}
			}
		}
	}
	// Default fallback to Easy (foundational recall) citing the active framework.
	if frameworkName != "" {
		return domain.DifficultyEasy, frameworkName + ": foundational recall"
	}
	return domain.DifficultyEasy, ""
}
