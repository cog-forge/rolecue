package ai

import (
	"context"
	"errors"

	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
	"google.golang.org/genai"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
)

// meteredModel records every request of one provider model in the AI usage ledger (KAN-396). It sits under
// loggedModel, so each retry and each fallback of a route is a call of its own, and a reply the caller later
// rejects is already counted.
type meteredModel struct {
	inner           model.BaseChatModel
	provider, model string
}

func metered(inner model.BaseChatModel, provider, modelName string) model.BaseChatModel {
	return &meteredModel{inner: inner, provider: provider, model: modelName}
}

func (m *meteredModel) Generate(ctx context.Context, input []*schema.Message, opts ...model.Option) (*schema.Message, error) {
	// A context already done sends nothing.
	if ctx.Err() != nil {
		return m.inner.Generate(ctx, input, opts...)
	}
	call := aiusage.Start(ctx, m.provider, m.model, "")
	msg, err := m.inner.Generate(ctx, input, opts...)
	result := aiusage.Result{Err: err, HTTPStatus: providerStatus(err), Quantities: tokenQuantities(msg)}
	if err != nil {
		result.Reason = llmFailureReason(err)
	}
	call.Finish(ctx, result)
	return msg, err
}

// Stream records the request with no usage: no caller in this API streams a reply.
func (m *meteredModel) Stream(ctx context.Context, input []*schema.Message, opts ...model.Option) (*schema.StreamReader[*schema.Message], error) {
	call := aiusage.Start(ctx, m.provider, m.model, "")
	reader, err := m.inner.Stream(ctx, input, opts...)
	call.Finish(ctx, aiusage.Result{Err: err, HTTPStatus: providerStatus(err)})
	return reader, err
}

// tokenQuantities splits the reported usage into billed meters. Cached tokens are part of the prompt count, and
// completion tokens already include reasoning in both the OpenAI-compatible and the Gemini adapter.
func tokenQuantities(msg *schema.Message) []aiusage.Quantity {
	if msg == nil || msg.ResponseMeta == nil || msg.ResponseMeta.Usage == nil {
		return nil
	}
	u := msg.ResponseMeta.Usage
	cached := u.PromptTokenDetails.CachedTokens
	var quantities []aiusage.Quantity
	for _, q := range []aiusage.Quantity{
		aiusage.Count(aiusage.InputTokens, int64(u.PromptTokens-cached)),
		aiusage.Count(aiusage.CachedInputTokens, int64(cached)),
		aiusage.Count(aiusage.OutputTokens, int64(u.CompletionTokens)),
	} {
		if q.Thousandths > 0 {
			quantities = append(quantities, q)
		}
	}
	return quantities
}

// providerStatus is the HTTP status of a failed request, or 0.
func providerStatus(err error) int {
	var apiErr genai.APIError
	if errors.As(err, &apiErr) {
		return apiErr.Code
	}
	return statusOf(err)
}
