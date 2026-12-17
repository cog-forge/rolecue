package handler

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type QuotaService interface {
	Quotas(context.Context, uuid.UUID) (domain.QuotaList, error)
	PendingQuotas(context.Context) (domain.QuotaList, error)
	RequestQuota(context.Context, uuid.UUID, domain.QuotaInput) (uuid.UUID, error)
	DecideQuota(context.Context, uuid.UUID, uuid.UUID, domain.Decision) error
}

func quotaActor(c *gin.Context, admin bool) (uuid.UUID, bool) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return uuid.Nil, false
	}
	if (admin && u.Role != "admin") || (!admin && u.Role != "recruiter" && u.Role != "candidate") {
		response.Error(c, apperror.New(apperror.CodeForbidden, "forbidden"))
		return uuid.Nil, false
	}
	return u.ID, true
}

// @Summary List my quota requests
// @Tags quota-requests
// @Security SessionCookie
// @Produce json
// @Success 200 {object} response.Envelope{data=domain.QuotaList}
// @Failure 400,401,403,429,500 {object} response.Envelope
// @Router /quota-requests [get]
func (h *AccountsHandler) Quotas(c *gin.Context) {
	actor, ok := quotaActor(c, false)
	if !ok {
		return
	}

	out, err := h.Quota.Quotas(c.Request.Context(), actor)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, out)
}

// @Summary Request a quota increase
// @Tags quota-requests
// @Security SessionCookie
// @Produce json
// @Accept json
// @Param input body domain.QuotaInput true "Input"
// @Success 200 {object} response.Envelope{data=string}
// @Failure 400,401,403,429,500 {object} response.Envelope
// @Router /quota-requests [post]
func (h *AccountsHandler) RequestQuota(c *gin.Context) {
	actor, ok := quotaActor(c, false)
	if !ok {
		return
	}
	var in domain.QuotaInput
	if c.ShouldBindJSON(&in) != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid input"))
		return
	}
	out, err := h.Quota.RequestQuota(c.Request.Context(), actor, in)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, out)
}

// @Summary List pending quota requests
// @Tags quota-requests
// @Security SessionCookie
// @Produce json
// @Success 200 {object} response.Envelope{data=domain.QuotaList}
// @Failure 400,401,403,429,500 {object} response.Envelope
// @Router /admin/quota-requests [get]
func (h *AccountsHandler) PendingQuotas(c *gin.Context) {
	_, ok := quotaActor(c, true)
	if !ok {
		return
	}

	out, err := h.Quota.PendingQuotas(c.Request.Context())
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, out)
}

// @Summary Decide a quota request
// @Tags quota-requests
// @Security SessionCookie
// @Produce json
// @Param id path string true "Request ID"
// @Accept json
// @Param input body domain.Decision true "Input"
// @Success 200 {object} response.Envelope{data=string}
// @Failure 400,401,403,429,500 {object} response.Envelope
// @Router /admin/quota-requests/{id}/decision [post]
func (h *AccountsHandler) DecideQuota(c *gin.Context) {
	actor, ok := quotaActor(c, true)
	if !ok {
		return
	}
	var in domain.Decision
	if c.ShouldBindJSON(&in) != nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "invalid input"))
		return
	}
	out, ok := accountID(c)
	if !ok {
		return
	}
	err := h.Quota.DecideQuota(c.Request.Context(), actor, out, in)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, out)
}
