package service

import (
	"context"
	"errors"
	"strings"
	"sync"

	"github.com/cog-forge/rolecue/api/internal/features/voice/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// maxPreviewCacheEntries bounds the in-memory samples: one short clip per voice is a few tens of KB, and a
// catalog has well under a hundred voices, so the whole catalog fits while memory stays bounded.
const maxPreviewCacheEntries = 256

// previewSentences is the fixed sample spoken per language. The text is never taken from the client, so
// the endpoint cannot be used to synthesize arbitrary speech or to burn the provider quota with long text.
var previewSentences = map[string]string{
	"en": "Hello, I'm your interviewer today. Take a breath, and we can begin whenever you're ready.",
	"vi": "Xin chào, hôm nay tôi là người phỏng vấn của bạn. Bạn hãy hít thở sâu và chúng ta bắt đầu khi bạn sẵn sàng nhé.",
	"fr": "Bonjour, je serai votre interviewer aujourd'hui. Prenez une inspiration, nous commencerons quand vous serez prêt.",
	"de": "Guten Tag, ich führe heute Ihr Vorstellungsgespräch. Atmen Sie durch, wir beginnen, sobald Sie bereit sind.",
	"es": "Hola, hoy seré tu entrevistador. Respira hondo y empezamos cuando estés listo.",
	"pt": "Olá, hoje eu serei o seu entrevistador. Respire fundo e começamos quando você estiver pronto.",
	"ja": "こんにちは、本日の面接を担当します。深呼吸をして、準備ができたら始めましょう。",
	"ko": "안녕하세요, 오늘 면접을 맡은 면접관입니다. 숨을 한번 고르시고, 준비되면 시작하겠습니다.",
	"zh": "你好，今天由我担任你的面试官。深呼吸一下，准备好了我们就开始。",
}

const defaultPreviewLanguage = "en"

// previewSentence picks the sample for a locale such as "vi-VN" by its language; an unknown or missing
// locale gets the English sample.
func previewSentence(locale string) string {
	language, _, _ := strings.Cut(strings.ToLower(locale), "-")
	if text, ok := previewSentences[language]; ok {
		return text
	}
	return previewSentences[defaultPreviewLanguage]
}

// previewCache keeps finished samples by provider voice and text, evicting the oldest when full. A sample
// of a voice never changes, and keying by the provider voice means a re-synced voice is not served stale.
type previewCache struct {
	mu      sync.Mutex
	entries map[string]domain.Preview
	order   []string
}

func (c *previewCache) get(key string) (domain.Preview, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	preview, ok := c.entries[key]
	return preview, ok
}

func (c *previewCache) put(key string, preview domain.Preview) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.entries == nil {
		c.entries = make(map[string]domain.Preview)
	}
	if _, exists := c.entries[key]; !exists {
		if len(c.order) >= maxPreviewCacheEntries {
			delete(c.entries, c.order[0])
			c.order = c.order[1:]
		}
		c.order = append(c.order, key)
	}
	c.entries[key] = preview
}

// Preview speaks a fixed sample with an active voice, so a Candidate or Recruiter can hear it before
// choosing it and an Admin before offering it. Samples are cached, so the provider is billed once per voice.
func (s *Service) Preview(ctx context.Context, role string, id uuid.UUID) (domain.Preview, error) {
	if role != "candidate" && role != "recruiter" && role != "admin" {
		return domain.Preview{}, apperror.New(apperror.CodeForbidden, "you cannot listen to voices")
	}
	target, err := s.repository.PreviewTarget(ctx, id)
	if err != nil {
		return domain.Preview{}, err
	}
	text := previewSentence(target.Locale)
	key := target.ProviderVoiceID + "\x00" + text
	if preview, ok := s.previews.get(key); ok {
		return preview, nil
	}
	result, err := s.synthesizer.Synthesize(aiusage.WithTask(ctx, "tts_voice_preview"), tts.Request{Text: text, ProviderVoiceID: target.ProviderVoiceID})
	if err != nil {
		if errors.Is(err, tts.ErrUnavailable) || errors.Is(err, tts.ErrTimeout) || errors.Is(err, tts.ErrQuota) ||
			errors.Is(err, tts.ErrInvalidVoice) || errors.Is(err, tts.ErrRejected) {
			return domain.Preview{}, apperror.Wrap(apperror.CodeVoiceProviderUnavailable, "the voice preview is not available right now", err)
		}
		return domain.Preview{}, apperror.Wrap(apperror.CodeInternal, "voice preview failed", err)
	}
	preview := domain.Preview{Audio: result.Audio, MimeType: result.MimeType}
	s.previews.put(key, preview)
	return preview, nil
}
