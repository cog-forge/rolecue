//go:build integration

package tests

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/inventory/domain"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/repository"
)

func uploadedMeta() domain.VRMMeta {
	return domain.VRMMeta{
		SpecVersion: "1.0", Name: "Model", Authors: []string{"Tester"}, LicenseURL: "https://vrm.dev/licenses/1.0/",
		CommercialUsage: "personalNonProfit", LipSync: true, Triangles: 42, Textures: 3,
	}
}

func TestCreateUploadedStoresTheSourceAndMeta(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	s.cleanupAvatars()
	owner := s.candidate(nil)
	key := newKey()
	s.registerKey(key)
	repo := repository.NewRepository(pool)

	created, err := repo.CreateUploaded(ctx, owner.ID, "Mia", "warm", key, uploadedMeta())
	if err != nil {
		t.Fatal(err)
	}
	if created.Source != domain.SourceUploaded || created.VRM == nil || created.VRM.Name != "Model" {
		t.Fatalf("created = %+v", created)
	}

	list, total, err := repo.List(ctx, owner.ID, 10, 0)
	if err != nil || total != 1 || len(list) != 1 {
		t.Fatalf("list = %+v total %d err %v", list, total, err)
	}
	got := list[0]
	if got.Source != domain.SourceUploaded || got.VRM == nil || got.VRM.LicenseURL != "https://vrm.dev/licenses/1.0/" || !got.VRM.LipSync || got.VRM.Triangles != 42 {
		t.Fatalf("listed = %+v vrm = %+v", got, got.VRM)
	}

	stored, err := repo.Get(ctx, owner.ID, created.ID)
	if err != nil || stored.ModelPath != key || stored.VRM == nil || stored.VRM.Textures != 3 {
		t.Fatalf("stored = %+v err %v", stored, err)
	}
}

func TestCreateKeepsConvertedAvatarsWithoutMeta(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	s.cleanupAvatars()
	owner := s.candidate(nil)
	key := newKey()
	s.registerKey(key)
	repo := repository.NewRepository(pool)

	created, err := repo.Create(ctx, owner.ID, "Alex", "calm", key)
	if err != nil {
		t.Fatal(err)
	}
	if created.Source != domain.SourceConverted || created.VRM != nil {
		t.Fatalf("created = %+v", created)
	}
	var source string
	var meta *string
	if err := pool.QueryRow(ctx, `SELECT source, vrm_meta::text FROM public.avatar_assets WHERE model_path = $1`, key).Scan(&source, &meta); err != nil {
		t.Fatal(err)
	}
	if source != "converted" || meta != nil {
		t.Fatalf("asset source = %q meta = %v", source, meta)
	}
}

func TestUploadedAvatarsDoNotUseTheConversionQuota(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	s.cleanupAvatars()
	owner := s.candidate(nil)
	repo := repository.NewRepository(pool)
	since := time.Now().Add(-time.Hour)

	uploaded, converted := newKey(), newKey()
	s.registerKey(uploaded)
	s.registerKey(converted)
	if _, err := repo.CreateUploaded(ctx, owner.ID, "Up", "calm", uploaded, uploadedMeta()); err != nil {
		t.Fatal(err)
	}
	if n, err := repo.CountRecentAvatars(ctx, owner.ID, since); err != nil || n != 0 {
		t.Fatalf("after an upload the quota count = %d, err %v; want 0", n, err)
	}
	if _, err := repo.Create(ctx, owner.ID, "Conv", "calm", converted); err != nil {
		t.Fatal(err)
	}
	if n, err := repo.CountRecentAvatars(ctx, owner.ID, since); err != nil || n != 1 {
		t.Fatalf("after a conversion the quota count = %d, err %v; want 1", n, err)
	}
}

func TestAssetSourceConstraintRejectsUnknownValues(t *testing.T) {
	ctx, pool := openPool(t)
	key := newKey()
	_, err := pool.Exec(ctx, `INSERT INTO public.avatar_assets (model_path, source) VALUES ($1, 'imported')`, key)
	if err == nil {
		_, _ = pool.Exec(ctx, `DELETE FROM public.avatar_assets WHERE model_path = $1`, key)
		t.Fatal("an unknown source must be refused")
	}
	_, err = pool.Exec(ctx, `INSERT INTO public.avatar_assets (model_path, vrm_meta) VALUES ($1, '[1]'::jsonb)`, key)
	if err == nil {
		_, _ = pool.Exec(ctx, `DELETE FROM public.avatar_assets WHERE model_path = $1`, key)
		t.Fatal("vrm_meta must be a JSON object")
	}
}
