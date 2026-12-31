package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant/uploadgranttest"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// The presigned path ends in the same checks and storage as the multipart UploadDocument.
func TestDocumentUploadCompletesThroughTheSharedFlow(t *testing.T) {
	ctx := context.Background()
	store, uploads := newStore(), uploadgranttest.New()
	svc := newService(t, &fakeRepository{}, store)
	svc.SetUploads(uploads)
	recruiter := uuid.New()

	ticket, err := svc.CreateDocumentUpload(ctx, recruiter, "recruiter", uploadgrant.TicketRequest{ContentType: pdfContentType, SizeBytes: 100})
	if err != nil {
		t.Fatal(err)
	}
	uploads.Put(ticket.UploadID, pdfContentType, fakePDF(validText()))

	_, err = svc.CompleteDocumentUpload(ctx, uuid.New(), "recruiter", ticket.UploadID)
	assertCode(t, err, apperror.CodeInvalidPDF)
	got, err := svc.CompleteDocumentUpload(ctx, recruiter, "recruiter", ticket.UploadID)
	if err != nil {
		t.Fatal(err)
	}
	if got.RawText != validText() || got.DocumentID == ticket.UploadID.String() {
		t.Fatalf("document = %+v; the verified bytes must be stored under a new key", got)
	}
	if _, ok := store.objects[got.DocumentID]; !ok {
		t.Fatal("the verified PDF was not stored")
	}
	_, err = svc.CompleteDocumentUpload(ctx, recruiter, "recruiter", ticket.UploadID)
	assertCode(t, err, apperror.CodeInvalidPDF)
}

func TestDocumentUploadKeepsThePDFChecks(t *testing.T) {
	ctx := context.Background()
	uploads := newStore()
	flow := uploadgranttest.New()
	svc := newService(t, &fakeRepository{}, uploads)
	svc.SetUploads(flow)
	recruiter := uuid.New()

	_, err := svc.CreateDocumentUpload(ctx, recruiter, "recruiter", uploadgrant.TicketRequest{ContentType: pdfContentType, SizeBytes: MaxPDFBytes + 1})
	assertCode(t, err, apperror.CodePDFTooLarge)
	_, err = svc.CreateDocumentUpload(ctx, recruiter, "candidate", uploadgrant.TicketRequest{ContentType: pdfContentType, SizeBytes: 1})
	assertCode(t, err, apperror.CodeForbidden)

	ticket, err := svc.CreateDocumentUpload(ctx, recruiter, "recruiter", uploadgrant.TicketRequest{ContentType: pdfContentType, SizeBytes: 5})
	if err != nil {
		t.Fatal(err)
	}
	flow.Put(ticket.UploadID, pdfContentType, []byte("hello"))
	_, err = svc.CompleteDocumentUpload(ctx, recruiter, "recruiter", ticket.UploadID)
	assertCode(t, err, apperror.CodeInvalidPDF)
	if uploads.uploads != 0 {
		t.Fatal("a refused PDF was stored")
	}
}
