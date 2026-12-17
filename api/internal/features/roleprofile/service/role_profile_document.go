package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"
	"unicode"

	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

type DocumentRepository interface {
	GetProfile(context.Context, uuid.UUID, uuid.UUID) (domain.RoleProfile, error)
	CreatePDFProfile(context.Context, uuid.UUID, string, string) (domain.RoleProfile, error)
	RecordUpload(context.Context, uuid.UUID, uuid.UUID) error
}

type RoleProfileDocumentApplication struct {
	repo    DocumentRepository
	store   storage.Store
	uploads uploadgrant.Uploads
	parser  PDFParser
}

func NewRoleProfileDocumentApplication(repo DocumentRepository, store storage.Store, uploads uploadgrant.Uploads, parser PDFParser) *RoleProfileDocumentApplication {
	return &RoleProfileDocumentApplication{repo: repo, store: store, uploads: uploads, parser: parser}
}

// documentPolicy is the shared upload flow's view of a Role Profile PDF.
var documentPolicy = uploadgrant.Policy{
	Purpose:      uploadgrant.PurposeRoleProfilePDF,
	MaxBytes:     MaxPDFBytes,
	ContentTypes: []string{"application/pdf"},
	TooLarge:     apperror.New(apperror.CodePDFTooLarge, "Choose a PDF up to 5 MB."),
	Invalid:      apperror.New(apperror.CodeInvalidPDF, "Choose a valid PDF up to 5 MB."),
	Unavailable:  uploadgrant.ErrUnavailable,
}

type UploadRequest struct {
	FileName    string `json:"fileName"`
	SizeBytes   int64  `json:"sizeBytes"`
	ContentType string `json:"contentType"`
}
type UploadTicket struct {
	UploadID uuid.UUID             `json:"uploadId"`
	Request  storage.SignedRequest `json:"request"`
}

// storageUnavailable keeps the storage failure as the cause so logs show what the store reported.
func storageUnavailable(cause error) error {
	return apperror.Wrap(apperror.CodeDocumentStorage, "Document storage is unavailable. Please retry.", cause)
}

// uploadRule names the first upload rule a request breaks, or "" when the request is valid.
func uploadRule(name string, input UploadRequest) string {
	switch {
	case !boundedText(name, 1, 200):
		return "filename length"
	case filepath.Base(name) != name || strings.ContainsAny(name, "\\/"):
		return "filename path"
	case strings.IndexFunc(name, unicode.IsControl) >= 0:
		return "filename control character"
	case !strings.EqualFold(filepath.Ext(name), ".pdf"):
		return "filename extension"
	case input.ContentType != "application/pdf":
		return "content type"
	case input.SizeBytes <= 0:
		return "size"
	}
	return ""
}

func (a *RoleProfileDocumentApplication) Create(ctx context.Context, user uuid.UUID, role string, input UploadRequest) (UploadTicket, error) {
	if err := requireCandidate(role); err != nil {
		return UploadTicket{}, err
	}
	if input.SizeBytes > MaxPDFBytes {
		return UploadTicket{}, apperror.New(apperror.CodePDFTooLarge, "Choose a PDF up to 5 MB.")
	}
	name := strings.TrimSpace(input.FileName)
	if rule := uploadRule(name, input); rule != "" {
		return UploadTicket{}, apperror.Wrap(apperror.CodeInvalidPDF, "Choose a PDF with a valid filename, up to 5 MB.", fmt.Errorf("upload rule failed: %s", rule))
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	ticket, err := a.uploads.Create(ctx, user, documentPolicy, uploadgrant.TicketRequest{ContentType: input.ContentType, SizeBytes: input.SizeBytes})
	if err != nil {
		return UploadTicket{}, err
	}
	return UploadTicket{UploadID: ticket.UploadID, Request: ticket.Request}, nil
}

func (a *RoleProfileDocumentApplication) Complete(ctx context.Context, user uuid.UUID, role string, id uuid.UUID) (domain.RoleProfile, error) {
	if err := requireCandidate(role); err != nil {
		return domain.RoleProfile{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	upload, err := a.uploads.Take(ctx, user, documentPolicy, id)
	if err != nil {
		return domain.RoleProfile{}, err
	}
	raw, err := a.parser.Parse(ctx, upload.Data)
	if err != nil {
		return domain.RoleProfile{}, err
	}
	// The verified bytes are kept under a key of their own: the staging object could still be replaced.
	storeDone := logger.Start(ctx, "roleprofile.document_store", zap.Int("size_bytes", len(upload.Data)))
	key, err := a.store.Upload(ctx, bytes.NewReader(upload.Data), "application/pdf")
	storeDone(err)
	if err != nil {
		return domain.RoleProfile{}, storageUnavailable(err)
	}
	stored, err := uuid.Parse(key)
	if err != nil {
		return domain.RoleProfile{}, storageUnavailable(err)
	}
	// CreatePDFProfile claims the grant of the stored key with the insert, so the key is attached once.
	if err := a.repo.RecordUpload(ctx, user, stored); err != nil {
		a.discard(ctx, key)
		return domain.RoleProfile{}, err
	}
	profile, err := a.repo.CreatePDFProfile(ctx, user, raw, key)
	if err != nil {
		a.discard(ctx, key)
		return domain.RoleProfile{}, err
	}
	return profile, nil
}

// discard deletes a stored PDF no profile references. A failure leaves it to the upload sweeper.
func (a *RoleProfileDocumentApplication) discard(ctx context.Context, key string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if err := a.store.Delete(ctx, key); err != nil && !errors.Is(err, storage.ErrNotFound) {
		logger.FromContext(ctx).Warn("unused Role Profile PDF not deleted", logger.Op("roleprofile.document_discard"), logger.Cause(err))
	}
}

func (a *RoleProfileDocumentApplication) Document(ctx context.Context, user uuid.UUID, role string, id uuid.UUID) (storage.SignedRequest, error) {
	if err := requireCandidate(role); err != nil {
		return storage.SignedRequest{}, err
	}
	profile, err := a.repo.GetProfile(ctx, user, id)
	if err != nil {
		return storage.SignedRequest{}, err
	}
	if profile.ContentPath == "" {
		return storage.SignedRequest{}, apperror.New(apperror.CodeJDNotFound, "This Role Profile has no original PDF.")
	}
	request, err := a.store.PresignGet(ctx, profile.ContentPath, time.Minute)
	if err != nil {
		return storage.SignedRequest{}, storageUnavailable(err)
	}
	return request, nil
}
