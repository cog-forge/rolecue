package handler

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/features/evaluation/service"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// GradeBandService is the grade colour settings of one Recruiter.
type GradeBandService interface {
	Get(ctx context.Context, userID uuid.UUID, role string) (service.GradeBandList, error)
	Replace(ctx context.Context, userID uuid.UUID, role string, bands []domain.GradeBand) (service.GradeBandList, error)
	Reset(ctx context.Context, userID uuid.UUID, role string) (service.GradeBandList, error)
}

// GradeBandHandler serves the Recruiter's grade colours.
type GradeBandHandler struct{ service GradeBandService }

// NewGradeBandHandler builds the handler.
func NewGradeBandHandler(service GradeBandService) *GradeBandHandler {
	return &GradeBandHandler{service: service}
}

type gradeBandsBody struct {
	Bands []domain.GradeBand `json:"bands"`
}

func (h *GradeBandHandler) respond(c *gin.Context, list service.GradeBandList, err error) {
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, list)
}

// Get godoc
// @Summary Read your grade colours
// @Description Recruiter only. The colour ranges used on your results, or the built-in ones when none are saved.
// @Tags evaluation
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=service.GradeBandList}
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Router /recruiter/grade-bands [get]
func (h *GradeBandHandler) Get(c *gin.Context) {
	userID, role, ok := evaluationUser(c)
	if !ok {
		return
	}
	list, err := h.service.Get(c.Request.Context(), userID, role)
	h.respond(c, list, err)
}

// Replace godoc
// @Summary Save your grade colours
// @Description Recruiter only. Replaces the whole list: 1 to 20 ranges with rising up_to percentages ending at 100, each with a #rrggbb colour and an optional name. Trusted Origin required.
// @Tags evaluation
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Success 200 {object} response.Envelope{data=service.GradeBandList}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Router /recruiter/grade-bands [put]
func (h *GradeBandHandler) Replace(c *gin.Context) {
	userID, role, ok := evaluationUser(c)
	if !ok {
		return
	}
	var body gradeBandsBody
	if !evaluationJSON(c, &body) {
		return
	}
	list, err := h.service.Replace(c.Request.Context(), userID, role, body.Bands)
	h.respond(c, list, err)
}

// Reset godoc
// @Summary Go back to the built-in grade colours
// @Description Recruiter only. Removes your saved ranges. Trusted Origin required.
// @Tags evaluation
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Success 200 {object} response.Envelope{data=service.GradeBandList}
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Router /recruiter/grade-bands [delete]
func (h *GradeBandHandler) Reset(c *gin.Context) {
	userID, role, ok := evaluationUser(c)
	if !ok {
		return
	}
	list, err := h.service.Reset(c.Request.Context(), userID, role)
	h.respond(c, list, err)
}
