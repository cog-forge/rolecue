package ai

import (
	"context"

	"github.com/cloudwego/eino/components/model"
	kd "github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	kp "github.com/cog-forge/rolecue/api/internal/features/knowledge/provider"
	ks "github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
)

var (
	_ ks.AnswerModel = (*TaskAdapter)(nil)
	_ ks.Embedder    = (*AzureEmbedder)(nil)
)

// Answer answers a Candidate's reverse question on the reverse_answer route (KAN-416). The reply is decoded inside
// every provider attempt, so an unusable reply falls back like a failed call. The knowledge service owns the
// grounding checks and turns any error into the fixed line.
func (a *TaskAdapter) Answer(ctx context.Context, in kd.ModelInput) (kd.Reply, error) {
	return Run(ctx, a.route, func(ctx context.Context, m model.BaseChatModel) (kd.Reply, error) {
		reply, err := kp.NewAnswerer(m).Answer(ctx, in)
		if a.route.legacy {
			return reply, err
		}
		return reply, outputError(err)
	})
}
