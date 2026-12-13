package service

import (
	"context"
	"io"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/converter"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/domain"
	"github.com/qmuntal/gltf"
)

// Capture the exact payload at the production upload boundary. No S3 or DB writes.
type previewStore struct {
	conversionStore
	doc gltf.Document
}

func (s *previewStore) Upload(_ context.Context, r io.ReadSeeker, mime string) (string, error) {
	if mime != "model/gltf-binary" {
		return "", os.ErrInvalid
	}
	if err := gltf.NewDecoder(r).Decode(&s.doc); err != nil {
		return "", err
	}
	return "avatar.vrm", nil
}

func TestAvaturnPipeline(t *testing.T) {
	if os.Getenv("AVATAR_CONVERSION_RUN") != "1" {
		t.Skip("requires Blender and a private Avaturn T2 GLB")
	}
	source, err := os.Open(os.Getenv("AVATAR_CONVERSION_FIXTURE"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = source.Close() }()
	info, err := source.Stat()
	if err != nil {
		t.Fatal(err)
	}
	repo := &creationRepository{capacity: domain.Capacity{Available: 1}}
	store := &previewStore{}
	runner := &converter.Blender{Binary: "blender", Timeout: 120 * time.Second, MaxOutput: 100 << 20, CommercialUsage: "personalNonProfit"}
	svc := NewAvatarConversionService(repo, store, runner, config.AvatarConversionConfig{Enabled: true, MaxInputBytes: 50 << 20})
	user := inventoryUser()
	_, err = svc.Create(context.Background(), user, source, info.Size(), domain.CreateAvatarInput{Name: "Avaturn test", Personality: "Friendly"})
	if err != nil {
		t.Fatal(err)
	}
	if repo.key != "avatar.vrm" || repo.owner != user.ID || store.doc.Extensions["VRMC_vrm"] == nil {
		t.Fatal("expected a converted VRM to be saved for the candidate")
	}
	roles := map[string]string{"Head_Mesh": "skin", "Body_Mesh": "skin", "Teeth_Mesh": "teeth", "Tongue_Mesh": "tongue", "Eye_Mesh": "eyes"}
	for _, mesh := range store.doc.Meshes {
		role, ok := roles[mesh.Name]
		if strings.HasPrefix(mesh.Name, "avaturn_hair_") {
			role, ok = "hair", true
		}
		for _, p := range mesh.Primitives {
			if p.Material == nil {
				continue
			}
			material := store.doc.Materials[*p.Material]
			extras, _ := material.Extras.(map[string]any)
			if !ok {
				if mesh.Name == "EyeAO_Mesh" || mesh.Name == "Eyelash_Mesh" || strings.HasPrefix(mesh.Name, "avaturn_glasses_") {
					if extras["roleCueSurface"] != nil {
						t.Errorf("altered transparent layer %s", mesh.Name)
					}
				}
				continue
			}
			if extras["roleCueSurface"] != "v1:"+role || material.PBRMetallicRoughness.MetallicFactorOrDefault() != 0 {
				t.Errorf("incorrect surface on %s", mesh.Name)
			}
			delete(roles, mesh.Name)
		}
	}
	if _, missing := roles["Head_Mesh"]; missing {
		t.Fatal("missing skin material")
	}
}
