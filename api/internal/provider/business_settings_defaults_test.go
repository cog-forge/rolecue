package provider

import (
	"testing"

	applicationdomain "github.com/cog-forge/rolecue/api/internal/features/application/domain"
	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	interviewdomain "github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	inventorydomain "github.com/cog-forge/rolecue/api/internal/features/inventory/domain"
	marketplacedomain "github.com/cog-forge/rolecue/api/internal/features/marketplace/domain"
	questionbankdomain "github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	roadmapdomain "github.com/cog-forge/rolecue/api/internal/features/roadmap/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
)

// The services keep their old constants as the fallback of a service nobody wired a live source into, and the
// settings package repeats them as its defaults. They must never drift apart: an unsaved deployment has to
// behave exactly as before.
func TestBusinessSettingDefaultsMatchTheLegacyConstants(t *testing.T) {
	d := bizsettings.Defaults(nil)
	checks := []struct {
		name         string
		setting, old int64
	}{
		{"practice price", int64(d.PracticePriceCoins), int64(interviewdomain.PracticeInterviewCoins)},
		{"inventory slot price", int64(d.InventorySlotPriceCoins), int64(inventorydomain.PricePerSlot)},
		{"interview slot price", int64(d.InterviewSlotPriceCoins), int64(applicationdomain.PricePerInterviewSlot)},
		{"marketplace minimum", int64(d.MarketplaceMinPriceCoins), int64(marketplacedomain.MinPriceCoins)},
		{"marketplace maximum", int64(d.MarketplaceMaxPriceCoins), int64(marketplacedomain.MaxPriceCoins)},
		{"core questions", int64(d.CoreQuestions), int64(evaluationdomain.DefaultQuestionLimit)},
		{"min questions per topic", int64(d.MinQuestionsPerTopic), int64(questionbankdomain.MinQuestionsPerTopic)},
	}
	for _, c := range checks {
		if c.setting != c.old {
			t.Errorf("%s: setting default %d, legacy constant %d", c.name, c.setting, c.old)
		}
	}
}

// The Roadmap scores a topic on a window of its most recent distinct questions; a bank with fewer questions per
// topic could never fill it, so the setting may only go up from the window.
func TestPerTopicMinimumFloorIsTheRoadmapScoringWindow(t *testing.T) {
	if int(bizsettings.MinPerTopicBound.Min) != roadmapdomain.WindowSize {
		t.Fatalf("floor %d, roadmap window %d", bizsettings.MinPerTopicBound.Min, roadmapdomain.WindowSize)
	}
	if int(bizsettings.Defaults(nil).MinQuestionsPerTopic) != roadmapdomain.WindowSize {
		t.Fatal("the default per-topic minimum must equal the roadmap window")
	}
}

// The marketplace range can never be wider than what the database CHECK of a listing price accepts.
func TestMarketplaceBoundsStayWithinTheHardListingLimits(t *testing.T) {
	if bizsettings.MarketplaceMinBound.Min < marketplacedomain.MinPriceCoins || bizsettings.MarketplaceMaxBound.Max > marketplacedomain.MaxPriceCoins {
		t.Fatalf("bounds %+v / %+v exceed the hard limits %d..%d", bizsettings.MarketplaceMinBound, bizsettings.MarketplaceMaxBound,
			marketplacedomain.MinPriceCoins, marketplacedomain.MaxPriceCoins)
	}
}
