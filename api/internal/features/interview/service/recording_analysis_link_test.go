package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

func TestAnalysisLinkIssuesAReadLinkForAReadyRecording(t *testing.T) {
	repo := &fakeRecordingRepository{state: readyRecordingWithETag(strPtr("etag-1"))}
	store := &fakeRecordingStore{headInfo: webmInfo("etag-1")}
	svc := newTestRecordingService(t, repo, store)
	link, err := svc.AnalysisLink(context.Background(), uuid.New(), time.Hour)
	if err != nil {
		t.Fatalf("AnalysisLink: %v", err)
	}
	if !strings.HasPrefix(link, "https://storage.example.test/get/") {
		t.Errorf("link = %q", link)
	}
	if store.getTTL != time.Hour {
		t.Errorf("ttl = %v, want 1h", store.getTTL)
	}
	if len(repo.access) != 0 {
		t.Errorf("a System Handler link must not write the Recruiter audit: %+v", repo.access)
	}
}

func TestAnalysisLinkRefusals(t *testing.T) {
	cases := map[string]struct {
		state domain.RecordingState
		store *fakeRecordingStore
		want  apperror.Code
	}{
		"not ready": {state: recruitmentRecordingState(domain.RecordProcessing, recordingPath("k")), store: &fakeRecordingStore{}, want: apperror.CodeRecordingNotFound},
		"no path":   {state: recruitmentRecordingState(domain.RecordReady, nil), store: &fakeRecordingStore{}, want: apperror.CodeRecordingNotFound},
		"object missing": {state: readyRecordingWithETag(strPtr("e")),
			store: &fakeRecordingStore{headErr: storage.ErrNotFound}, want: apperror.CodeRecordingNotFound},
		"object changed": {state: readyRecordingWithETag(strPtr("e")),
			store: &fakeRecordingStore{headInfo: webmInfo("other")}, want: apperror.CodeRecordingIntegrity},
		"unknown media type": {state: readyRecordingWithETag(nil),
			store: &fakeRecordingStore{headInfo: storage.ObjectInfo{ETag: "e", ContentType: "text/html"}}, want: apperror.CodeRecordingIntegrity},
		"storage down": {state: readyRecordingWithETag(nil),
			store: &fakeRecordingStore{headErr: errors.New("timeout")}, want: apperror.CodeInternal},
	}
	for name, c := range cases {
		repo := &fakeRecordingRepository{state: c.state}
		svc := newTestRecordingService(t, repo, c.store)
		_, err := svc.AnalysisLink(context.Background(), uuid.New(), time.Hour)
		if !apperror.IsCode(err, c.want) {
			t.Errorf("%s: err = %v, want %s", name, err, c.want)
		}
		if repo.failChangedCalls != 0 {
			t.Errorf("%s: the link request must not mark the recording failed", name)
		}
	}
}

func TestAnalysisLinkReadsAnApplicationWithoutAnInterview(t *testing.T) {
	repo := &fakeRecordingRepository{stateErr: domain.ErrRecordingNotFound}
	svc := newTestRecordingService(t, repo, &fakeRecordingStore{})
	if _, err := svc.AnalysisLink(context.Background(), uuid.New(), time.Hour); !apperror.IsCode(err, apperror.CodeRecordingNotFound) {
		t.Fatalf("err = %v", err)
	}
}
