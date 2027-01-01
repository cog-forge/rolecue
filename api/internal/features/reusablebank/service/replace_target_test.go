package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/google/uuid"
)

type targetsOnly struct {
	previewStore
	targets map[uuid.UUID]uuid.UUID
}

func (t targetsOnly) LoadPreviewTargets(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (map[uuid.UUID]uuid.UUID, error) {
	return t.targets, nil
}

// "replace_old" used to accept any question of the bank as its target.
func TestReplaceOnlyTheMatchedQuestion(t *testing.T) {
	core, matched, other, preview := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	ps := targetsOnly{targets: map[uuid.UUID]uuid.UUID{core: matched}}
	item := func(action string, target *uuid.UUID) []domain.BulkSaveConfirmItem {
		return []domain.BulkSaveConfirmItem{{CoreQuestionID: core, Action: action, TargetID: target}}
	}
	check := func(id *uuid.UUID, items []domain.BulkSaveConfirmItem) error {
		return replaceOnlyMatched(context.Background(), ps, uuid.New(), uuid.New(), id, items)
	}
	if err := check(&preview, item(domain.ActionReplaceOld, &matched)); err != nil {
		t.Fatal(err)
	}
	if err := check(&preview, item(domain.ActionReplaceOld, &other)); err == nil {
		t.Fatal("an unrelated target was accepted")
	}
	if err := check(nil, item(domain.ActionMergeTags, &matched)); err == nil {
		t.Fatal("a merge without a preview was accepted")
	}
	if err := check(nil, item(domain.ActionSaveNew, nil)); err != nil {
		t.Fatal(err)
	}
}
