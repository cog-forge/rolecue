// Package aiusagetest lets a test see how the calls made under a context would be recorded.
package aiusagetest

import (
	"context"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
)

type store struct{ call *aiusage.Call }

func (s store) Insert(_ context.Context, c aiusage.Call) error   { *s.call = c; return nil }
func (s store) Finish(context.Context, aiusage.Completion) error { return nil }
func (s store) Defer(context.Context, uuid.UUID, string) error   { return nil }
func (s store) FindByRef(context.Context, string) (aiusage.Call, bool, error) {
	return aiusage.Call{}, false, nil
}

// Labels returns the call a provider adapter would start under ctx: its task and interview ID.
func Labels(ctx context.Context) aiusage.Call {
	var call aiusage.Call
	aiusage.Start(aiusage.WithRecorder(ctx, aiusage.NewRecorder(store{&call})), "provider", "model", "")
	return call
}
