package handler

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// UploadTicketRequest asks for a presigned upload (docs/uploads.md). The PUT is bound to this exact
// content type and size.
type UploadTicketRequest struct {
	ContentType string `json:"content_type" example:"application/pdf"`
	SizeBytes   int64  `json:"size_bytes" example:"204800"`
}

// UploadTicket is a presigned upload: PUT the file to request with its headers, then complete upload_id.
// The request is a bearer grant that expires within minutes.
type UploadTicket struct {
	UploadID uuid.UUID             `json:"upload_id"`
	Request  storage.SignedRequest `json:"request"`
}

func uploadTicketView(ticket uploadgrant.Ticket) UploadTicket {
	return UploadTicket{UploadID: ticket.UploadID, Request: ticket.Request}
}

// uploadTicketRequest reads a strict UploadTicketRequest body.
func uploadTicketRequest(c *gin.Context) (uploadgrant.TicketRequest, bool) {
	var body UploadTicketRequest
	if !strictJSON(c, &body) {
		return uploadgrant.TicketRequest{}, false
	}
	return uploadgrant.TicketRequest{ContentType: body.ContentType, SizeBytes: body.SizeBytes}, true
}

// strictJSON decodes one small JSON object with no unknown fields.
func strictJSON(c *gin.Context, target any) bool {
	invalid := func() bool {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid request body"))
		return false
	}
	if c.ContentType() != "application/json" {
		response.Error(c, apperror.New(apperror.CodeValidation, "Content-Type must be application/json"))
		return false
	}
	decoder := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return invalid()
	}
	var extra any
	if decoder.Decode(&extra) != io.EOF {
		return invalid()
	}
	return true
}

// uploadID reads the upload id path parameter.
func uploadID(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param("uploadId"))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid upload ID"))
		return uuid.Nil, false
	}
	return id, true
}
