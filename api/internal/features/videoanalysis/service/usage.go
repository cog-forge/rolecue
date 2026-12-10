package service

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/contentunderstanding"
)

var errAbandoned = errors.New("video analysis given up before it finished")

// usageRef keys the ledger row of an analysis by its operation, without storing the provider's URL.
func usageRef(operation string) string {
	sum := sha256.Sum256([]byte(operation))
	return "video:" + hex.EncodeToString(sum[:])
}

// billed turns an analysis' usage into ledger meters: the video itself, the contextualisation, and the model
// tokens at the price of the Foundry deployment that billed them.
func billed(u contentunderstanding.Usage) []aiusage.Quantity {
	quantities := []aiusage.Quantity{
		aiusage.Duration(aiusage.VideoSeconds, time.Duration(u.VideoHours*float64(time.Hour)).Round(time.Millisecond)),
		aiusage.Count(aiusage.ContextualizationTokens, u.ContextualizationToken),
	}
	for _, m := range u.Models {
		for _, q := range []aiusage.Quantity{aiusage.Count(aiusage.InputTokens, m.Input), aiusage.Count(aiusage.OutputTokens, m.Output)} {
			if q.Thousandths > 0 {
				q.RateProvider, q.RateModel = "azure_foundry", m.Model
				quantities = append(quantities, q)
			}
		}
	}
	return quantities
}

// providerStatus is the HTTP status of a refused call, or 0.
func providerStatus(err error) int {
	var failure *contentunderstanding.Error
	if errors.As(err, &failure) {
		return failure.Status
	}
	return 0
}
