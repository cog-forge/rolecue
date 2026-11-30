package service

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/voice/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

func TestNewRequiresASynthesizer(t *testing.T) {
	if _, err := New(&fakeRepository{}, nil); err == nil {
		t.Fatal("New accepted a nil synthesizer")
	}
}

func TestPreviewSpeaksTheSampleOfTheVoiceLanguage(t *testing.T) {
	cases := map[string]string{
		"vi-VN": previewSentences["vi"],
		"en-US": previewSentences["en"],
		"ja-JP": previewSentences["ja"],
		"":      previewSentences["en"],
		"xx-XX": previewSentences["en"],
	}
	for locale, want := range cases {
		fake := tts.NewFake()
		repo := &fakeRepository{target: domain.PreviewTarget{ProviderVoiceID: "voice-" + locale, Locale: locale}}
		preview, err := newServiceWith(t, repo, fake).Preview(context.Background(), "candidate", uuid.New())
		if err != nil {
			t.Fatalf("%q: %v", locale, err)
		}
		if len(preview.Audio) == 0 {
			t.Fatalf("%q: empty audio", locale)
		}
		calls := fake.Calls()
		if len(calls) != 1 || calls[0].Text != want || calls[0].ProviderVoiceID != "voice-"+locale {
			t.Fatalf("%q: synthesized %+v", locale, calls)
		}
	}
}

func TestPreviewIsCachedPerProviderVoice(t *testing.T) {
	fake := tts.NewFake()
	repo := &fakeRepository{target: domain.PreviewTarget{ProviderVoiceID: "en-US-AvaNeural", Locale: "en-US"}}
	svc := newServiceWith(t, repo, fake)
	for range 3 {
		if _, err := svc.Preview(context.Background(), "recruiter", uuid.New()); err != nil {
			t.Fatal(err)
		}
	}
	if n := len(fake.Calls()); n != 1 {
		t.Fatalf("provider called %d times, want 1", n)
	}
	repo.target.ProviderVoiceID = "en-US-AndrewNeural"
	if _, err := svc.Preview(context.Background(), "recruiter", uuid.New()); err != nil {
		t.Fatal(err)
	}
	if n := len(fake.Calls()); n != 2 {
		t.Fatalf("a different provider voice must be spoken, provider called %d times", n)
	}
}

func TestPreviewCacheIsBounded(t *testing.T) {
	var cache previewCache
	for i := 0; i < maxPreviewCacheEntries+10; i++ {
		cache.put(strings.Repeat("k", i+1), domain.Preview{Audio: []byte{1}})
	}
	if len(cache.entries) != maxPreviewCacheEntries || len(cache.order) != maxPreviewCacheEntries {
		t.Fatalf("cache holds %d entries, want %d", len(cache.entries), maxPreviewCacheEntries)
	}
	if _, ok := cache.get("k"); ok {
		t.Fatal("the oldest entry was not evicted")
	}
}

func TestPreviewRefusesOtherRoles(t *testing.T) {
	for _, role := range []string{"admin", "", "owner"} {
		repo := &fakeRepository{}
		_, err := newService(t, repo).Preview(context.Background(), role, uuid.New())
		assertCode(t, err, apperror.CodeForbidden)
		if repo.targetCalls != 0 {
			t.Fatalf("%q: repository was read", role)
		}
	}
}

func TestPreviewPassesVoiceNotFoundThrough(t *testing.T) {
	want := apperror.New(apperror.CodeVoiceNotFound, "voice not found")
	_, err := newService(t, &fakeRepository{err: want}).Preview(context.Background(), "candidate", uuid.New())
	if !errors.Is(err, want) {
		t.Fatalf("error = %v, want %v", err, want)
	}
}

func TestPreviewMapsProviderFailures(t *testing.T) {
	for _, providerErr := range []error{tts.ErrUnavailable, tts.ErrTimeout, tts.ErrQuota, tts.ErrInvalidVoice, tts.ErrRejected} {
		repo := &fakeRepository{target: domain.PreviewTarget{ProviderVoiceID: "en-US-AvaNeural", Locale: "en-US"}}
		_, err := newServiceWith(t, repo, tts.NewFake(tts.WithFakeError(providerErr))).Preview(context.Background(), "candidate", uuid.New())
		assertCode(t, err, apperror.CodeVoiceProviderUnavailable)
	}
	repo := &fakeRepository{target: domain.PreviewTarget{ProviderVoiceID: "en-US-AvaNeural", Locale: "en-US"}}
	_, err := newServiceWith(t, repo, tts.NewFake(tts.WithFakeError(errors.New("boom")))).Preview(context.Background(), "candidate", uuid.New())
	assertCode(t, err, apperror.CodeInternal)
}
