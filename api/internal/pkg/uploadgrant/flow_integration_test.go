//go:build integration

package uploadgrant

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

type memoryObject struct {
	data        []byte
	contentType string
}

// memoryStore stands in for S3: PresignPut hands out a key, put plays the browser's PUT.
type memoryStore struct {
	mu      sync.Mutex
	objects map[string]memoryObject
}

func newMemoryStore() *memoryStore { return &memoryStore{objects: map[string]memoryObject{}} }

func (s *memoryStore) PresignPut(_ context.Context, contentType string, size int64, ttl time.Duration) (storage.UploadGrant, error) {
	return storage.UploadGrant{Key: uuid.NewString(), Request: storage.SignedRequest{Method: "PUT", URL: "http://storage.test/x",
		Headers: map[string]string{"Content-Type": contentType}, ExpiresAt: time.Now().Add(ttl)}}, nil
}

func (s *memoryStore) Download(_ context.Context, key string) (storage.Object, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	object, ok := s.objects[key]
	if !ok {
		return storage.Object{}, storage.ErrNotFound
	}
	return storage.Object{Body: io.NopCloser(bytes.NewReader(object.data)), ContentType: object.contentType, Size: int64(len(object.data))}, nil
}

func (s *memoryStore) Delete(_ context.Context, key string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.objects, key)
	return nil
}

func (s *memoryStore) put(key uuid.UUID, contentType string, data []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.objects[key.String()] = memoryObject{data: data, contentType: contentType}
}

func (s *memoryStore) has(key uuid.UUID) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, ok := s.objects[key.String()]
	return ok
}

var (
	errTooLarge    = apperror.New(apperror.CodePDFTooLarge, "too large")
	errInvalid     = apperror.New(apperror.CodeInvalidPDF, "invalid")
	errUnavailable = apperror.New(apperror.CodeValidation, "unavailable")
	testPolicy     = Policy{Purpose: PurposeApplicationCV, MaxBytes: 16, ContentTypes: []string{"application/pdf"},
		TTL: time.Minute, TooLarge: errTooLarge, Invalid: errInvalid, Unavailable: errUnavailable}
)

func testFlow(t *testing.T) (*Flow, *memoryStore, *pgxpool.Pool, uuid.UUID, uuid.UUID) {
	t.Helper()
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		t.Skip("DATABASE_URL is not set (load ../.env)")
	}
	pool, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	users := make([]uuid.UUID, 0, 2)
	rows, err := pool.Query(context.Background(), `SELECT id FROM public.users ORDER BY id LIMIT 2`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		users = append(users, id)
	}
	if len(users) < 2 {
		t.Skip("needs two seeded users")
	}
	store := newMemoryStore()
	return NewFlow(pool, store), store, pool, users[0], users[1]
}

func wantErr(t *testing.T, err, want error) {
	t.Helper()
	if !errors.Is(err, want) {
		t.Fatalf("error = %v, want %v", err, want)
	}
}

func TestFlowCreateChecksTheDeclaredFile(t *testing.T) {
	flow, _, _, owner, _ := testFlow(t)
	ctx := context.Background()

	_, err := flow.Create(ctx, owner, testPolicy, TicketRequest{ContentType: "application/pdf", SizeBytes: 17})
	wantErr(t, err, errTooLarge)
	_, err = flow.Create(ctx, owner, testPolicy, TicketRequest{ContentType: "image/png", SizeBytes: 4})
	wantErr(t, err, errInvalid)
	_, err = flow.Create(ctx, owner, testPolicy, TicketRequest{ContentType: "application/pdf", SizeBytes: 0})
	wantErr(t, err, errInvalid)
	ticket, err := flow.Create(ctx, owner, testPolicy, TicketRequest{ContentType: "application/pdf", SizeBytes: 4})
	if err != nil || ticket.UploadID == uuid.Nil || ticket.Request.Method != "PUT" {
		t.Fatalf("ticket = %+v, err = %v", ticket, err)
	}
}

func TestFlowTakeReturnsTheOwnersFileOnce(t *testing.T) {
	flow, store, _, owner, other := testFlow(t)
	ctx := context.Background()
	ticket, err := flow.Create(ctx, owner, testPolicy, TicketRequest{ContentType: "application/pdf", SizeBytes: 4})
	if err != nil {
		t.Fatal(err)
	}

	_, err = flow.Take(ctx, owner, testPolicy, ticket.UploadID)
	wantErr(t, err, errUnavailable) // not uploaded yet; the grant stays usable
	store.put(ticket.UploadID, "application/pdf", []byte("%PDF"))

	_, err = flow.Take(ctx, other, testPolicy, ticket.UploadID)
	wantErr(t, err, errUnavailable)
	other2 := testPolicy
	other2.Purpose = PurposeKnowledgeDocument
	_, err = flow.Take(ctx, owner, other2, ticket.UploadID)
	wantErr(t, err, errUnavailable)

	upload, err := flow.Take(ctx, owner, testPolicy, ticket.UploadID)
	if err != nil || string(upload.Data) != "%PDF" || upload.ContentType != "application/pdf" {
		t.Fatalf("upload = %+v, err = %v", upload, err)
	}
	if store.has(ticket.UploadID) {
		t.Fatal("the staging object must be deleted after take")
	}
	store.put(ticket.UploadID, "application/pdf", []byte("%PDF"))
	_, err = flow.Take(ctx, owner, testPolicy, ticket.UploadID)
	wantErr(t, err, errUnavailable)
}

func TestFlowTakeChecksTheStoredObject(t *testing.T) {
	flow, store, _, owner, _ := testFlow(t)
	ctx := context.Background()
	cases := []struct {
		name        string
		contentType string
		data        []byte
		want        error
	}{
		{"oversize", "application/pdf", bytes.Repeat([]byte("a"), 17), errTooLarge},
		{"spoofed content type", "image/png", []byte("%PDF"), errInvalid},
		{"empty", "application/pdf", []byte{}, errInvalid},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ticket, err := flow.Create(ctx, owner, testPolicy, TicketRequest{ContentType: "application/pdf", SizeBytes: 4})
			if err != nil {
				t.Fatal(err)
			}
			store.put(ticket.UploadID, tc.contentType, tc.data)
			_, err = flow.Take(ctx, owner, testPolicy, ticket.UploadID)
			wantErr(t, err, tc.want)
		})
	}
}

func TestFlowRefusesAnExpiredUpload(t *testing.T) {
	flow, store, pool, owner, _ := testFlow(t)
	ctx := context.Background()
	ticket, err := flow.Create(ctx, owner, testPolicy, TicketRequest{ContentType: "application/pdf", SizeBytes: 4})
	if err != nil {
		t.Fatal(err)
	}
	store.put(ticket.UploadID, "application/pdf", []byte("%PDF"))
	if _, err := pool.Exec(ctx, `UPDATE public.upload_grants SET created_at = created_at - interval '3 minutes' WHERE key = $1`, ticket.UploadID); err != nil {
		t.Fatal(err)
	}
	_, err = flow.Take(ctx, owner, testPolicy, ticket.UploadID)
	wantErr(t, err, errUnavailable)
}

func TestFlowSweepsAbandonedUploads(t *testing.T) {
	flow, store, pool, owner, _ := testFlow(t)
	ctx := context.Background()
	staged, err := flow.Create(ctx, owner, testPolicy, TicketRequest{ContentType: "application/pdf", SizeBytes: 4})
	if err != nil {
		t.Fatal(err)
	}
	store.put(staged.UploadID, "application/pdf", []byte("%PDF"))
	unused, attached, fresh := uuid.New(), uuid.New(), uuid.New()
	for _, key := range []uuid.UUID{unused, attached, fresh} {
		if err := Record(ctx, pool, owner, key, PurposeJobPostingPDF); err != nil {
			t.Fatal(err)
		}
		store.put(key, "application/pdf", []byte("%PDF"))
	}
	if err := Consume(ctx, pool, owner, attached.String(), PurposeJobPostingPDF); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE public.upload_grants SET created_at = created_at - interval '2 days' WHERE key = ANY($1)`,
		[]uuid.UUID{staged.UploadID, unused, attached}); err != nil {
		t.Fatal(err)
	}

	if _, err := flow.SweepAbandoned(ctx, time.Now()); err != nil {
		t.Fatal(err)
	}
	if store.has(staged.UploadID) || store.has(unused) {
		t.Fatal("abandoned staging and unused objects must be deleted")
	}
	if !store.has(attached) || !store.has(fresh) {
		t.Fatal("an attached document and a fresh upload must be kept")
	}
	var left int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM public.upload_grants WHERE key = ANY($1)`,
		[]uuid.UUID{staged.UploadID, unused}).Scan(&left); err != nil || left != 0 {
		t.Fatalf("grants left = %d, err = %v", left, err)
	}
}

// A staging upload id passed where a stored document id is expected must not attach: its object is swept.
func TestConsumeRefusesAStagingKey(t *testing.T) {
	flow, _, pool, owner, _ := testFlow(t)
	ctx := context.Background()
	policy := testPolicy
	policy.Purpose = PurposeJobPostingPDF
	ticket, err := flow.Create(ctx, owner, policy, TicketRequest{ContentType: "application/pdf", SizeBytes: 4})
	if err != nil {
		t.Fatal(err)
	}
	wantErr(t, Consume(ctx, pool, owner, ticket.UploadID.String(), PurposeJobPostingPDF), ErrUnavailable)
}

func TestFlowTakeStreamHandsOverTheStreamOnce(t *testing.T) {
	flow, store, _, owner, other := testFlow(t)
	ctx := context.Background()
	ticket, err := flow.Create(ctx, owner, testPolicy, TicketRequest{ContentType: "application/pdf", SizeBytes: 4})
	if err != nil {
		t.Fatal(err)
	}
	_, err = flow.TakeStream(ctx, owner, testPolicy, ticket.UploadID)
	wantErr(t, err, errUnavailable) // not uploaded yet; the grant stays usable
	store.put(ticket.UploadID, "application/pdf", []byte("%PDF"))
	_, err = flow.TakeStream(ctx, other, testPolicy, ticket.UploadID)
	wantErr(t, err, errUnavailable)

	staged, err := flow.TakeStream(ctx, owner, testPolicy, ticket.UploadID)
	if err != nil {
		t.Fatal(err)
	}
	data, _ := io.ReadAll(staged.Body)
	if string(data) != "%PDF" || staged.Size != 4 || staged.ContentType != "application/pdf" {
		t.Fatalf("staged = %+v, data = %q", staged, data)
	}
	if !store.has(ticket.UploadID) {
		t.Fatal("the staging object stays until the feature has read it")
	}
	// The grant is consumed at once, so a second completion cannot start while the first reads.
	_, err = flow.TakeStream(ctx, owner, testPolicy, ticket.UploadID)
	wantErr(t, err, errUnavailable)
	if err := staged.Close(); err != nil {
		t.Fatal(err)
	}
	if store.has(ticket.UploadID) {
		t.Fatal("Close must delete the staging object")
	}
}

func TestFlowTakeStreamChecksTheStoredObject(t *testing.T) {
	flow, store, _, owner, _ := testFlow(t)
	ctx := context.Background()
	cases := []struct {
		name        string
		contentType string
		data        []byte
		want        error
	}{
		{"oversize", "application/pdf", bytes.Repeat([]byte("a"), 17), errTooLarge},
		{"spoofed content type", "image/png", []byte("%PDF"), errInvalid},
		{"empty", "application/pdf", []byte{}, errInvalid},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ticket, err := flow.Create(ctx, owner, testPolicy, TicketRequest{ContentType: "application/pdf", SizeBytes: 4})
			if err != nil {
				t.Fatal(err)
			}
			store.put(ticket.UploadID, tc.contentType, tc.data)
			_, err = flow.TakeStream(ctx, owner, testPolicy, ticket.UploadID)
			wantErr(t, err, tc.want)
			// A refused object does not consume the grant (the client may re-upload within the window).
			store.put(ticket.UploadID, "application/pdf", []byte("%PDF"))
			if _, err := flow.TakeStream(ctx, owner, testPolicy, ticket.UploadID); err != nil {
				t.Fatalf("grant must stay usable after a refusal: %v", err)
			}
		})
	}
}
