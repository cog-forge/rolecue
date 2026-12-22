package handler

import (
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
)

// PracticePrice godoc
// @Summary Your practice session price
// @Description Candidate only. What a practice session you start now would be charged, in coins: your own price when an Admin set one, otherwise the price in the business settings (GET /public/pricing). It is the amount POST /interviews debits, so the setup screen can show it and decide whether the wallet is needed (0 means free). Reads nothing else and charges nothing. Errors: FORBIDDEN (not a Candidate).
// @Tags interviews
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=domain.PracticePrice}
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /interviews/practice-price [get]
func (h *InterviewHandler) PracticePrice(c *gin.Context) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	price, err := h.service.PracticePrice(c.Request.Context(), user.ID, user.Role)
	if err != nil {
		response.Error(c, err)
		return
	}
	// The price is this account's and an Admin can change it at any time: never kept by a cache.
	c.Header("Cache-Control", "no-store")
	response.OK(c, price)
}
