package service

import (
	"bytes"
	"context"
	"errors"
	"io"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/converter"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant/uploadgranttest"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type vrmRepo struct {
	capacity       domain.Capacity
	created        []vrmCreated
	err            error
	keyReferenced  bool
	keyRefErr      error
}

type vrmCreated struct {
	owner       uuid.UUID
	name, key   string
	personality string
	meta        domain.VRMMeta
}

func (r *vrmRepo) Summary(context.Context, uuid.UUID) (domain.Capacity, error) {
	return r.capacity, nil
}

func (r *vrmRepo) CreateUploaded(_ context.Context, owner uuid.UUID, name, personality, key string, meta domain.VRMMeta) (domain.Avatar, error) {
	if r.err != nil {
		return domain.Avatar{}, r.err
	}
	r.created = append(r.created, vrmCreated{owner: owner, name: name, personality: personality, key: key, meta: meta})
	return domain.Avatar{ID: uuid.New(), Name: name, Personality: personality, Source: domain.SourceUploaded, VRM: &meta}, nil
}

func (r *vrmRepo) ModelKeyReferenced(context.Context, string) (bool, error) {
	return r.keyReferenced, r.keyRefErr
}

// vrmStore keeps what the service stores under its own key.
type vrmStore struct {
	uploadErr   error
	body        []byte
	contentType string
	deleted     []string
}

func (s *vrmStore) Upload(_ context.Context, body io.ReadSeeker, contentType string) (string, error) {
	if s.uploadErr != nil {
		return "", s.uploadErr
	}
	data, err := io.ReadAll(body)
	if err != nil {
		return "", err
	}
	s.body, s.contentType = data, contentType
	return "avatars/stored", nil
}

func (s *vrmStore) Delete(_ context.Context, key string) error {
	s.deleted = append(s.deleted, key)
	return nil
}

// vrmCheck reads only the first bytes, like the real validator that stops at the end of the last texture.
type vrmCheck struct {
	info  converter.VRMInfo
	err   error
	size  int64
	limit int64
	head  []byte
}

func (c *vrmCheck) validate(r io.Reader, size, limit int64) (converter.VRMInfo, error) {
	c.size, c.limit = size, limit
	c.head = make([]byte, 4)
	_, _ = io.ReadFull(r, c.head)
	return c.info, c.err
}

type vrmEnv struct {
	repo    *vrmRepo
	store   *vrmStore
	check   *vrmCheck
	uploads *uploadgranttest.Uploads
	service *AvatarVRMService
}

func newVRMEnv() vrmEnv {
	env := vrmEnv{repo: &vrmRepo{capacity: domain.Capacity{Capacity: 3, Available: 2}}, store: &vrmStore{}, check: &vrmCheck{}, uploads: uploadgranttest.New()}
	cfg := config.AvatarConversionConfig{Enabled: true, MaxInputBytes: 50 << 20, MaxOutputBytes: 100 << 20}
	env.service = NewAvatarVRMService(env.repo, env.store, env.uploads, cfg)
	env.service.validate = env.check.validate
	return env
}

// uploaded plays the browser: asks for a ticket as user and PUTs data.
func (e vrmEnv) uploaded(t *testing.T, user authdomain.User, data []byte) uuid.UUID {
	t.Helper()
	ticket, err := e.service.CreateUpload(context.Background(), user, uploadgrant.TicketRequest{ContentType: "model/gltf-binary", SizeBytes: int64(len(data))})
	if err != nil {
		t.Fatal(err)
	}
	e.uploads.Put(ticket.UploadID, "model/gltf-binary", data)
	return ticket.UploadID
}

// uploaderOf is the same account in good standing, so the upload exists before the case under test refuses it.
func uploaderOf(u authdomain.User) authdomain.User {
	return authdomain.User{ID: u.ID, Role: "candidate", EmailVerified: true}
}

func vrmInput() domain.VRMCompleteInput {
	return domain.VRMCompleteInput{CreateAvatarInput: domain.CreateAvatarInput{Name: "Mia", Personality: "Friendly and direct"}, RightsConfirmed: true}
}

func wantAppError(t *testing.T, err error, code apperror.Code) {
	t.Helper()
	var appErr *apperror.AppError
	if !errors.As(err, &appErr) || appErr.Code != code {
		t.Fatalf("err = %v, want code %s", err, code)
	}
}

func TestAvatarVRMServiceStoresTheValidatedUpload(t *testing.T) {
	env := newVRMEnv()
	env.check.info = converter.VRMInfo{SpecVersion: "1.0", Name: "Model", Authors: []string{"A"}, LicenseURL: "https://vrm.dev/licenses/1.0/", LipSync: true, Triangles: 100, Textures: 2}
	user := inventoryUser()
	data := []byte("glTF-the-whole-file-including-bytes-the-validator-never-reads")
	id := env.uploaded(t, user, data)

	avatar, err := env.service.CompleteUpload(context.Background(), user, id, vrmInput())
	if err != nil {
		t.Fatal(err)
	}
	if len(env.repo.created) != 1 {
		t.Fatalf("created %d avatars", len(env.repo.created))
	}
	got := env.repo.created[0]
	if got.owner != user.ID || got.key != "avatars/stored" || got.name != "Mia" || got.personality != "Friendly and direct" {
		t.Fatalf("stored %+v", got)
	}
	if got.meta.Name != "Model" || got.meta.LicenseURL != "https://vrm.dev/licenses/1.0/" || !got.meta.LipSync || got.meta.Textures != 2 {
		t.Fatalf("meta = %+v", got.meta)
	}
	if env.check.size != int64(len(data)) || env.check.limit != 100<<20 || string(env.check.head) != "glTF" {
		t.Fatalf("validated size %d limit %d head %q; want the file size, AVATAR_MAX_OUTPUT_BYTES and the file's first bytes", env.check.size, env.check.limit, env.check.head)
	}
	if !bytes.Equal(env.store.body, data) || env.store.contentType != "model/gltf-binary" {
		t.Fatalf("stored %d bytes as %q; want the uploaded file unchanged", len(env.store.body), env.store.contentType)
	}
	if avatar.Source != domain.SourceUploaded || avatar.VRM == nil {
		t.Fatalf("avatar = %+v", avatar)
	}
}

func TestAvatarVRMServiceRefusals(t *testing.T) {
	locked := authdomain.User{ID: uuid.New(), Role: "candidate", EmailVerified: true, IsLocked: true}
	tests := []struct {
		name  string
		user  authdomain.User
		input domain.VRMCompleteInput
		setup func(*vrmEnv)
		code  apperror.Code
	}{
		{"locked account", locked, vrmInput(), func(*vrmEnv) {}, apperror.CodeForbidden},
		{"bad metadata", inventoryUser(), domain.VRMCompleteInput{CreateAvatarInput: domain.CreateAvatarInput{Name: " ", Personality: "x"}, RightsConfirmed: true}, func(*vrmEnv) {}, apperror.CodeValidation},
		{"rights not confirmed", inventoryUser(), domain.VRMCompleteInput{CreateAvatarInput: vrmInput().CreateAvatarInput}, func(*vrmEnv) {}, apperror.CodeValidation},
		{"inventory full", inventoryUser(), vrmInput(), func(e *vrmEnv) { e.repo.capacity.IsFull = true }, apperror.CodeInventoryFull},
		{"invalid vrm", inventoryUser(), vrmInput(), func(e *vrmEnv) {
			e.check.err = &converter.VRMError{Reason: converter.ReasonMissingBone, Detail: "humanoid bone head is missing or points at no node"}
		}, apperror.CodeAvatarVRMInvalid},
		{"storage down", inventoryUser(), vrmInput(), func(e *vrmEnv) { e.store.uploadErr = errors.New("boom") }, apperror.CodeAvatarPersistenceFailed},
		{"database failure", inventoryUser(), vrmInput(), func(e *vrmEnv) { e.repo.err = errors.New("db down") }, apperror.CodeAvatarPersistenceFailed},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			env := newVRMEnv()
			// The upload exists for tt.user's id so only the case under test can refuse it.
			id := env.uploaded(t, uploaderOf(tt.user), []byte("glTF....."))
			tt.setup(&env)
			_, err := env.service.CompleteUpload(context.Background(), tt.user, id, tt.input)
			wantAppError(t, err, tt.code)
			if len(env.repo.created) != 0 {
				t.Fatal("a refused upload must not create an avatar")
			}
			if env.store.body != nil && tt.code != apperror.CodeAvatarPersistenceFailed {
				t.Fatal("a refused upload must not be stored")
			}
		})
	}
}

func TestAvatarVRMServiceDeletesItsCopyWhenTheDatabaseFails(t *testing.T) {
	env := newVRMEnv()
	env.repo.err = errors.New("db down")
	user := inventoryUser()
	_, err := env.service.CompleteUpload(context.Background(), user, env.uploaded(t, user, []byte("glTF....")), vrmInput())
	wantAppError(t, err, apperror.CodeAvatarPersistenceFailed)
	if len(env.store.deleted) != 1 || env.store.deleted[0] != "avatars/stored" {
		t.Fatalf("deleted %v; the stored copy must not be left without an avatar", env.store.deleted)
	}
}

func TestAvatarVRMServiceReportsTheReason(t *testing.T) {
	env := newVRMEnv()
	env.check.err = &converter.VRMError{Reason: converter.ReasonVRM0, Detail: "VRM 0.x is not supported; export the model as VRM 1.0"}
	user := inventoryUser()
	_, err := env.service.CompleteUpload(context.Background(), user, env.uploaded(t, user, []byte("glTF....")), vrmInput())
	wantAppError(t, err, apperror.CodeAvatarVRMInvalid)
	var appErr *apperror.AppError
	_ = errors.As(err, &appErr)
	details, ok := appErr.Details.(map[string]string)
	if !ok || details["reason"] != converter.ReasonVRM0 {
		t.Fatalf("details = %#v", appErr.Details)
	}
}

func TestAvatarVRMServiceRefusesAnUploadItDoesNotKnow(t *testing.T) {
	env := newVRMEnv()
	_, err := env.service.CompleteUpload(context.Background(), inventoryUser(), uuid.New(), vrmInput())
	wantAppError(t, err, apperror.CodeValidation)
	owner := inventoryUser()
	id := env.uploaded(t, owner, []byte("glTF...."))
	_, err = env.service.CompleteUpload(context.Background(), inventoryUser(), id, vrmInput()) // another user
	wantAppError(t, err, apperror.CodeValidation)
}

func TestAvatarVRMServiceTicketRefusals(t *testing.T) {
	env := newVRMEnv()
	ctx := context.Background()
	_, err := env.service.CreateUpload(ctx, authdomain.User{ID: uuid.New(), Role: "candidate", EmailVerified: true, IsLocked: true}, uploadgrant.TicketRequest{ContentType: "model/gltf-binary", SizeBytes: 10})
	wantAppError(t, err, apperror.CodeForbidden)
	_, err = env.service.CreateUpload(ctx, inventoryUser(), uploadgrant.TicketRequest{ContentType: "model/gltf-binary", SizeBytes: 101 << 20})
	wantAppError(t, err, apperror.CodeAvatarSourceTooLarge)
	env.repo.capacity.IsFull = true
	_, err = env.service.CreateUpload(ctx, inventoryUser(), uploadgrant.TicketRequest{ContentType: "model/gltf-binary", SizeBytes: 10})
	wantAppError(t, err, apperror.CodeInventoryFull)
}

func TestAvatarVRMPolicy(t *testing.T) {
	p := newVRMEnv().service.policy
	if p.Purpose != uploadgrant.PurposeAvatarVRM || p.MaxBytes != 100<<20 || p.TTL < 15*time.Minute {
		t.Fatalf("policy = %+v; want avatar_vrm, AVATAR_MAX_OUTPUT_BYTES and a 15 minute window for large files", p)
	}
}

func TestAvatarVRMServiceRecordsTheRightsConfirmation(t *testing.T) {
	at := time.Date(2026, 12, 18, 9, 30, 0, 0, time.UTC)
	tests := []struct {
		name       string
		permission string
		want       string
	}{
		{"open licence asks for the right to use", "everyone", domain.RightsRightToUse},
		{"authorized-only still asks for the right to use", "onlyAuthorized", domain.RightsRightToUse},
		{"no permission field asks for the right to use", "", domain.RightsRightToUse},
		{"author-only licence asks for authorship", "onlyAuthor", domain.RightsAuthor},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			env := newVRMEnv()
			env.service.now = func() time.Time { return at }
			env.check.info = converter.VRMInfo{SpecVersion: "1.0", AvatarPermission: tt.permission}
			user := inventoryUser()
			id := env.uploaded(t, user, []byte("glTF....."))
			avatar, err := env.service.CompleteUpload(context.Background(), user, id, vrmInput())
			if err != nil {
				t.Fatal(err)
			}
			got := env.repo.created[0].meta
			if got.RightsConfirmation != tt.want || got.RightsConfirmedAt == nil || !got.RightsConfirmedAt.Equal(at) {
				t.Fatalf("meta rights = %q at %v; want %q at %v", got.RightsConfirmation, got.RightsConfirmedAt, tt.want, at)
			}
			if got.AvatarPermission != tt.permission || avatar.VRM == nil || avatar.VRM.RightsConfirmation != tt.want {
				t.Fatalf("meta = %+v, avatar vrm = %+v", got, avatar.VRM)
			}
		})
	}
}

func TestAvatarVRMServiceNamesTheMissingConfirmationAndKeepsTheUpload(t *testing.T) {
	env := newVRMEnv()
	user := inventoryUser()
	id := env.uploaded(t, user, []byte("glTF....."))
	input := vrmInput()
	input.RightsConfirmed = false
	_, err := env.service.CompleteUpload(context.Background(), user, id, input)
	wantAppError(t, err, apperror.CodeValidation)
	if fields := apperror.FieldsOf(err); len(fields) != 1 || fields[0].Field != "rights_confirmed" || fields[0].Reason != apperror.ReasonRequired {
		t.Fatalf("fields = %+v; want only rights_confirmed, required", fields)
	}
	// The refusal comes before the upload is taken, so ticking the box and sending again still works.
	if _, err := env.service.CompleteUpload(context.Background(), user, id, vrmInput()); err != nil {
		t.Fatalf("retry after ticking the box: %v", err)
	}
}

func TestAvatarVRMServiceKeepsReferencedObjectOnCreateError(t *testing.T) {
	t.Run("referenced key is not deleted", func(t *testing.T) {
		env := newVRMEnv()
		env.repo.err = errors.New("ambiguous commit error")
		env.repo.keyReferenced = true
		user := inventoryUser()
		id := env.uploaded(t, user, []byte("glTF....."))
		if _, err := env.service.CompleteUpload(context.Background(), user, id, vrmInput()); err == nil {
			t.Fatal("expected error")
		}
		if len(env.store.deleted) != 0 {
			t.Fatalf("expected referenced object to be kept, deleted = %v", env.store.deleted)
		}
	})

	t.Run("reference check error keeps object", func(t *testing.T) {
		env := newVRMEnv()
		env.repo.err = errors.New("db error")
		env.repo.keyRefErr = errors.New("lookup failed")
		user := inventoryUser()
		id := env.uploaded(t, user, []byte("glTF....."))
		if _, err := env.service.CompleteUpload(context.Background(), user, id, vrmInput()); err == nil {
			t.Fatal("expected error")
		}
		if len(env.store.deleted) != 0 {
			t.Fatalf("expected object to be kept when reference check fails, deleted = %v", env.store.deleted)
		}
	})
}
