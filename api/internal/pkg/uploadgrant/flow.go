package uploadgrant

import (
	"context"
	"errors"
	"io"
	"slices"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// The standard upload (docs/uploads.md): the browser asks for a ticket, PUTs the file straight to
// storage with the presigned request, then asks the feature to complete it. Completion reads the
// staging object back, checks it against the Policy and hands the bytes to the feature, which runs
// its own content checks and stores the bytes under a key of its own. The staging object is never
// kept: while its PUT is valid the client could still replace it.

const (
	PurposeApplicationCV     = "application_cv"
	PurposeKnowledgeDocument = "knowledge_document"
	PurposeAvatarVRM         = "avatar_vrm"
)

const (
	// DefaultTTL is how long a presigned PUT stays valid when the Policy names none.
	DefaultTTL = 5 * time.Minute
	// stagedSweepAfter must exceed the completion window (2 × TTL) of every Policy.
	stagedSweepAfter = time.Hour
	// unusedSweepAfter is how long a stored document may wait to be attached (a Job Posting form).
	unusedSweepAfter = 24 * time.Hour
	sweepBatch       = 100
)

// Policy is what a feature accepts for one purpose. The errors are the feature's own, so each
// screen keeps the messages and codes it has always shown.
type Policy struct {
	Purpose      string
	MaxBytes     int64
	ContentTypes []string
	TTL          time.Duration
	// TooLarge answers a declared or stored size over MaxBytes.
	TooLarge error
	// Invalid answers an empty file, a type outside ContentTypes or a stored object that differs.
	Invalid error
	// Unavailable answers an upload that is unknown, someone else's, used, expired or not uploaded yet.
	// The answers are the same so the response does not reveal which.
	Unavailable error
}

func (p Policy) ttl() time.Duration {
	if p.TTL > 0 {
		return p.TTL
	}
	return DefaultTTL
}

func (p Policy) accepts(contentType string) bool {
	return slices.ContainsFunc(p.ContentTypes, func(t string) bool { return strings.EqualFold(t, contentType) })
}

// Ticket is the answer to a create request. The request is a bearer grant: never log it.
type Ticket struct {
	UploadID uuid.UUID             `json:"upload_id"`
	Request  storage.SignedRequest `json:"request"`
}

// TicketRequest is the body of a create request.
type TicketRequest struct {
	ContentType string `json:"content_type"`
	SizeBytes   int64  `json:"size_bytes"`
}

// Upload is a verified staging object, read into memory.
type Upload struct {
	Data        []byte
	ContentType string
}

// DB is satisfied by pgx pools.
type DB interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Store is the part of storage.Store the flow uses.
type Store interface {
	PresignPut(ctx context.Context, contentType string, size int64, ttl time.Duration) (storage.UploadGrant, error)
	Download(ctx context.Context, key string) (storage.Object, error)
	Delete(ctx context.Context, key string) error
}

type Flow struct {
	db    DB
	store Store
	now   func() time.Time
}

func NewFlow(db DB, store Store) *Flow {
	return &Flow{db: db, store: store, now: time.Now}
}

// Create checks the declared type and size and issues a presigned PUT bound to both, owned by owner.
func (f *Flow) Create(ctx context.Context, owner uuid.UUID, policy Policy, input TicketRequest) (Ticket, error) {
	if input.SizeBytes > policy.MaxBytes {
		return Ticket{}, policy.TooLarge
	}
	if input.SizeBytes <= 0 || !policy.accepts(input.ContentType) {
		return Ticket{}, policy.Invalid
	}
	grant, err := f.store.PresignPut(ctx, input.ContentType, input.SizeBytes, policy.ttl())
	if err != nil {
		return Ticket{}, storageError(err)
	}
	key, err := uuid.Parse(grant.Key)
	if err != nil {
		return Ticket{}, storageError(err)
	}
	if _, err := f.db.Exec(ctx, `INSERT INTO public.upload_grants (key, owner_id, purpose, staged) VALUES ($1, $2, $3, true)`,
		key, owner, policy.Purpose); err != nil {
		return Ticket{}, storageError(err)
	}
	return Ticket{UploadID: key, Request: grant.Request}, nil
}

// Read verifies that the upload is the owner's, unused and recent, then reads the staging object and
// checks it against the policy. It neither consumes the grant nor deletes the object, for a feature
// that consumes the grant in its own transaction (call Discard after). Most features call Take.
func (f *Flow) Read(ctx context.Context, owner uuid.UUID, policy Policy, id uuid.UUID) (Upload, error) {
	if err := f.checkGrant(ctx, owner, policy, id); err != nil {
		return Upload{}, err
	}
	object, err := f.open(ctx, policy, id)
	if err != nil {
		return Upload{}, err
	}
	defer func() { _ = object.Body.Close() }()
	data, err := io.ReadAll(io.LimitReader(object.Body, policy.MaxBytes+1))
	if err != nil {
		return Upload{}, storageError(err)
	}
	if int64(len(data)) != object.Size {
		return Upload{}, policy.Invalid
	}
	return Upload{Data: data, ContentType: object.ContentType}, nil
}

// checkGrant answers policy.Unavailable unless the upload is the owner's, for this purpose, unused and recent.
func (f *Flow) checkGrant(ctx context.Context, owner uuid.UUID, policy Policy, id uuid.UUID) error {
	var found bool
	err := f.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM public.upload_grants
 WHERE key = $1 AND owner_id = $2 AND purpose = $3 AND staged AND consumed_at IS NULL AND created_at > $4)`,
		id, owner, policy.Purpose, f.now().Add(-2*policy.ttl())).Scan(&found)
	if err != nil {
		return storageError(err)
	}
	if !found {
		return policy.Unavailable
	}
	return nil
}

// open starts the staging object's download and checks its size and type against the policy. The caller closes Body.
// The PUT signature binds type and length; these checks are the second line, on what arrived.
func (f *Flow) open(ctx context.Context, policy Policy, id uuid.UUID) (storage.Object, error) {
	object, err := f.store.Download(ctx, id.String())
	if errors.Is(err, storage.ErrNotFound) {
		return storage.Object{}, policy.Unavailable
	}
	if err != nil {
		return storage.Object{}, storageError(err)
	}
	if object.Size > policy.MaxBytes {
		_ = object.Body.Close()
		return storage.Object{}, policy.TooLarge
	}
	if object.Size <= 0 || !policy.accepts(object.ContentType) {
		_ = object.Body.Close()
		return storage.Object{}, policy.Invalid
	}
	return object, nil
}

// consume claims the grant in one statement so the same upload cannot be completed twice.
func (f *Flow) consume(ctx context.Context, owner uuid.UUID, policy Policy, id uuid.UUID) error {
	tag, err := f.db.Exec(ctx, `UPDATE public.upload_grants SET consumed_at = CURRENT_TIMESTAMP
 WHERE key = $1 AND owner_id = $2 AND purpose = $3 AND staged AND consumed_at IS NULL`, id, owner, policy.Purpose)
	if err != nil {
		return storageError(err)
	}
	if tag.RowsAffected() != 1 {
		return policy.Unavailable
	}
	return nil
}

// Take reads and verifies the upload, consumes its grant so it cannot be used twice, and deletes the
// staging object. The feature then validates the bytes and stores them under its own key.
func (f *Flow) Take(ctx context.Context, owner uuid.UUID, policy Policy, id uuid.UUID) (Upload, error) {
	upload, err := f.Read(ctx, owner, policy, id)
	if err != nil {
		return Upload{}, err
	}
	if err := f.consume(ctx, owner, policy, id); err != nil {
		return Upload{}, err
	}
	f.Discard(ctx, id)
	return upload, nil
}

// Staged is a verified staging object that is read as a stream instead of into memory, for files too large to hold.
// Close it when done: it closes the body and deletes the staging object.
type Staged struct {
	Body        io.ReadCloser
	Size        int64
	ContentType string
	discard     func()
}

func (s Staged) Close() error {
	err := s.Body.Close()
	if s.discard != nil {
		s.discard()
	}
	return err
}

// NewStaged wraps a stream that has no staging object to delete, for tests of features that read one.
func NewStaged(body io.ReadCloser, size int64, contentType string) Staged {
	return Staged{Body: body, Size: size, ContentType: contentType}
}

// TakeStream is Take for large files: it verifies the upload and consumes its grant, but hands the feature the
// object's stream. The feature reads it once (validating, and copying to its own key), then calls Close, which
// deletes the staging object. Until then the object stays, and the sweeper removes it if the process dies.
func (f *Flow) TakeStream(ctx context.Context, owner uuid.UUID, policy Policy, id uuid.UUID) (Staged, error) {
	if err := f.checkGrant(ctx, owner, policy, id); err != nil {
		return Staged{}, err
	}
	object, err := f.open(ctx, policy, id)
	if err != nil {
		return Staged{}, err
	}
	if err := f.consume(ctx, owner, policy, id); err != nil {
		_ = object.Body.Close()
		return Staged{}, err
	}
	return Staged{Body: object.Body, Size: object.Size, ContentType: object.ContentType, discard: func() { f.Discard(ctx, id) }}, nil
}

// Discard deletes a staging object after its grant was consumed. A failure leaves the object to the sweeper.
func (f *Flow) Discard(ctx context.Context, id uuid.UUID) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if err := f.store.Delete(ctx, id.String()); err != nil && !errors.Is(err, storage.ErrNotFound) {
		logger.FromContext(ctx).Warn("staging upload not deleted; the sweeper retries", logger.Op("upload.discard"), logger.Cause(err))
	}
}

// SweepAbandoned deletes the objects and grants of staging uploads past their window, and of stored
// documents never attached within a day. It is a system job; it returns how many grants it removed.
func (f *Flow) SweepAbandoned(ctx context.Context, now time.Time) (int, error) {
	rows, err := f.db.Query(ctx, `SELECT key FROM public.upload_grants
 WHERE (staged AND created_at < $1) OR (NOT staged AND consumed_at IS NULL AND created_at < $2)
 ORDER BY created_at LIMIT $3`, now.Add(-stagedSweepAfter), now.Add(-unusedSweepAfter), sweepBatch)
	if err != nil {
		return 0, err
	}
	keys, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return 0, err
	}
	removed := 0
	for _, key := range keys {
		if err := f.store.Delete(ctx, key.String()); err != nil && !errors.Is(err, storage.ErrNotFound) {
			logger.FromContext(ctx).Warn("abandoned upload not deleted", logger.Op("upload.sweep"), logger.Cause(err))
			continue
		}
		if _, err := f.db.Exec(ctx, `DELETE FROM public.upload_grants WHERE key = $1`, key); err != nil {
			return removed, err
		}
		removed++
	}
	return removed, nil
}

func storageError(cause error) error {
	return apperror.Wrap(apperror.CodeInternal, "Upload storage is unavailable. Please retry.", cause)
}

// Uploads is the part of the Flow a feature calls; features depend on it so their tests can use a fake.
type Uploads interface {
	Create(ctx context.Context, owner uuid.UUID, policy Policy, input TicketRequest) (Ticket, error)
	Take(ctx context.Context, owner uuid.UUID, policy Policy, id uuid.UUID) (Upload, error)
}

var _ Uploads = (*Flow)(nil)
