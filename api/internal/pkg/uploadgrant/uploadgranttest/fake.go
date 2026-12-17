// Package uploadgranttest is an in-memory uploadgrant.Uploads for feature tests. The Flow's own checks
// (size, type, owner, expiry) are tested against the database in package uploadgrant.
package uploadgranttest

import (
	"context"
	"sync"

	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/google/uuid"
)

type grant struct {
	owner    uuid.UUID
	purpose  string
	upload   *uploadgrant.Upload
	consumed bool
}

type Uploads struct {
	mu     sync.Mutex
	grants map[uuid.UUID]*grant
}

func New() *Uploads { return &Uploads{grants: map[uuid.UUID]*grant{}} }

func (u *Uploads) Create(_ context.Context, owner uuid.UUID, policy uploadgrant.Policy, input uploadgrant.TicketRequest) (uploadgrant.Ticket, error) {
	if input.SizeBytes > policy.MaxBytes {
		return uploadgrant.Ticket{}, policy.TooLarge
	}
	if input.SizeBytes <= 0 {
		return uploadgrant.Ticket{}, policy.Invalid
	}
	id := uuid.New()
	u.mu.Lock()
	defer u.mu.Unlock()
	u.grants[id] = &grant{owner: owner, purpose: policy.Purpose}
	return uploadgrant.Ticket{UploadID: id}, nil
}

// Put plays the browser's PUT to storage.
func (u *Uploads) Put(id uuid.UUID, contentType string, data []byte) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if g, ok := u.grants[id]; ok {
		g.upload = &uploadgrant.Upload{Data: data, ContentType: contentType}
	}
}

func (u *Uploads) Take(_ context.Context, owner uuid.UUID, policy uploadgrant.Policy, id uuid.UUID) (uploadgrant.Upload, error) {
	u.mu.Lock()
	defer u.mu.Unlock()
	g, ok := u.grants[id]
	if !ok || g.owner != owner || g.purpose != policy.Purpose || g.consumed || g.upload == nil {
		return uploadgrant.Upload{}, policy.Unavailable
	}
	g.consumed = true
	return *g.upload, nil
}
