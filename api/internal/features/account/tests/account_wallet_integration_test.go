//go:build integration

package tests

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/google/uuid"
)

// A trade has another person on the other side: the copy shows its direction and never who they are.
func TestExportHoldsOnlyTheOwnersWalletAvatarsAndListings(t *testing.T) {
	f := newFixture(t)
	alice, bob := f.user("candidate"), f.user("recruiter")
	f.exec(`INSERT INTO public.wallets (user_id, balance) VALUES ($1, 42) ON CONFLICT (user_id) DO UPDATE SET balance = 42`, alice.ID)
	trade := func(from, to, description string) {
		f.exec(`INSERT INTO public.transactions ("from", "to", amount, currency, description, status) VALUES ($1, $2, 9, 'COIN', $3, 'success')`, from, to, description)
	}
	trade(alice.ID.String(), bob.ID.String(), "bought")
	trade(bob.ID.String(), alice.ID.String(), "sold")
	trade(bob.ID.String(), "system", "not hers")
	for owner, name := range map[uuid.UUID]string{alice.ID: "hers", bob.ID: "his"} {
		asset, inventory := uuid.New(), uuid.New()
		f.exec(`INSERT INTO public.avatar_assets (id, created_by, model_path) VALUES ($1, $2, $3)`, asset, bob.ID, asset.String())
		f.exec(`INSERT INTO public.inventories (id, user_id, slot) VALUES ($1, $2, 3)`, inventory, owner)
		f.exec(`INSERT INTO public.avatars (inventory_id, name, personality, asset_id) VALUES ($1, $2, 'calm', $3)`, inventory, name, asset)
		if owner == bob.ID {
			f.exec(`INSERT INTO public.avatar_listings (seller_id, asset_id, title, default_personality, price_coins, rights_note) VALUES ($1, $2, 'his listing', 'calm', 9, 'I made it')`, owner, asset)
		}
	}

	out, err := f.svc.Export(f.ctx, alice)
	if err != nil {
		t.Fatal(err)
	}
	if out.Wallet.BalanceCoins != 42 || len(out.Wallet.Transactions) != 2 {
		t.Fatalf("wallet = %+v", out.Wallet)
	}
	directions := map[string]string{}
	for _, tx := range out.Wallet.Transactions {
		directions[*tx.Description] = tx.Direction
	}
	if directions["bought"] != "out" || directions["sold"] != "in" {
		t.Fatalf("directions = %v", directions)
	}
	if len(out.Avatars) != 1 || out.Avatars[0].Name != "hers" || !out.Avatars[0].Purchased || len(out.MarketplaceListings) != 0 {
		t.Fatalf("avatars = %+v, listings = %+v", out.Avatars, out.MarketplaceListings)
	}
	body, err := json.Marshal(out)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(body), bob.ID.String()) {
		t.Fatal("the copy names the other person of a trade")
	}

	his, err := f.svc.Export(f.ctx, bob)
	if err != nil {
		t.Fatal(err)
	}
	if len(his.MarketplaceListings) != 1 || len(his.Avatars) != 1 || his.Avatars[0].Purchased || his.Wallet.BalanceCoins != 0 {
		t.Fatalf("seller export = %+v", his)
	}
}
