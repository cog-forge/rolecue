package handler

import (
	"context"
	"net/http"
	"time"

	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// AvatarVRMUploadService is the presigned upload of a ready-made VRM 1.0 (docs/uploads.md).
type AvatarVRMUploadService interface {
	CreateUpload(context.Context, authdomain.User, uploadgrant.TicketRequest) (uploadgrant.Ticket, error)
	CompleteUpload(context.Context, authdomain.User, uuid.UUID, domain.VRMCompleteInput) (domain.Avatar, error)
}

// WithVRM adds the VRM upload endpoints. Without it they answer 500 like any unconfigured upload.
func (h *AvatarCreateHandler) WithVRM(service AvatarVRMUploadService) *AvatarCreateHandler {
	h.vrm = service
	return h
}

// vrmCompleteDeadline covers reading up to 100 MiB back from storage, checking it and storing a copy.
const vrmCompleteDeadline = 3 * time.Minute

// CreateVRMUpload godoc
// @Summary Ask to upload a VRM 1.0 avatar
// @Description Candidate/Recruiter only. Answers a presigned PUT bound to the declared type and size (model/gltf-binary or application/octet-stream, up to AVATAR_MAX_OUTPUT_BYTES, 100 MiB by default). PUT the file to request.url with request.headers within 15 minutes, then POST /inventory/avatars/vrm-uploads/{uploadId}/complete. Refused with INVENTORY_FULL when no slot is free, AVATAR_SOURCE_TOO_LARGE over the cap. Trusted Origin required.
// @Tags inventory
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param body body UploadTicketRequest true "The VRM to upload"
// @Success 201 {object} response.Envelope{data=UploadTicket}
// @Failure 400,401,403,409,413,429 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /inventory/avatars/vrm-uploads [post]
func (h *AvatarCreateHandler) CreateVRMUpload(c *gin.Context) {
	user, ok := inventoryUser(c)
	if !ok {
		return
	}
	if h.vrm == nil {
		response.Error(c, apperror.New(apperror.CodeInternal, "VRM uploads are not configured"))
		return
	}
	input, ok := uploadTicketRequest(c)
	if !ok {
		return
	}
	ticket, err := h.vrm.CreateUpload(c.Request.Context(), user, input)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, uploadTicketView(ticket))
}

// CompleteVRMUpload godoc
// @Summary Finish a VRM 1.0 avatar upload
// @Description Candidate/Recruiter only. Reads the uploaded file back as a stream, checks it is a VRM 1.0 (VRM 0.x is refused; lip-sync is not required), stores a copy and creates a private avatar for practice interviews. The avatar has source "uploaded" and carries the model's licence as vrm. It does not count towards the daily conversion quota. Listing it on the Marketplace is a separate step and goes through review. Errors: AVATAR_VRM_INVALID (422, error.details.reason says why), AVATAR_SOURCE_TOO_LARGE, INVENTORY_FULL, VALIDATION_ERROR (rights_confirmed is not true; not uploaded yet, not yours, used or expired). The owner confirms they may use the model; the API records which statement (right to use, or authorship when the model's avatarPermission is onlyAuthor) and when, in vrm.rights_confirmation and vrm.rights_confirmed_at. Trusted Origin required.
// @Tags inventory
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param uploadId path string true "Upload ID" format(uuid)
// @Param body body domain.VRMCompleteInput true "Name and personality of the avatar, and rights_confirmed: true"
// @Success 201 {object} response.Envelope{data=domain.Avatar}
// @Failure 400,401,403,409,413,422,429 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /inventory/avatars/vrm-uploads/{uploadId}/complete [post]
func (h *AvatarCreateHandler) CompleteVRMUpload(c *gin.Context) {
	user, ok := inventoryUser(c)
	if !ok {
		return
	}
	// The role is refused before the path is read, so a role that owns no avatars learns nothing about upload ids.
	if user.Role != "candidate" && user.Role != "recruiter" {
		response.Error(c, apperror.New(apperror.CodeForbidden, "account is not permitted to access a personal avatar inventory"))
		return
	}
	if h.vrm == nil {
		response.Error(c, apperror.New(apperror.CodeInternal, "VRM uploads are not configured"))
		return
	}
	id, ok := uploadID(c)
	if !ok {
		return
	}
	var metadata domain.VRMCompleteInput
	if !strictJSON(c, &metadata) {
		return
	}
	// Checking a large file can outlast the server's write timeout; a writer without deadlines (tests) just keeps its own.
	_ = http.NewResponseController(c.Writer).SetWriteDeadline(time.Now().Add(vrmCompleteDeadline))
	avatar, err := h.vrm.CompleteUpload(c.Request.Context(), user, id, metadata)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, avatar)
}
