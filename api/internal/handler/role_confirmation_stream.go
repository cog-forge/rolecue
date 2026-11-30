package handler

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	roadmapdomain "github.com/cog-forge/rolecue/api/internal/features/roadmap/domain"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const roleConfirmationStream = "text/event-stream"

type roleConfirmationEvent struct {
	Phase  roadmapdomain.PreparationPhase `json:"phase,omitempty"`
	Status int                            `json:"status,omitempty"`
	Result *response.Envelope             `json:"result,omitempty"`
}

func (h *RoleProfileHandler) streamConfirmation(c *gin.Context, user authdomain.User, id uuid.UUID) {
	c.Header("Content-Type", roleConfirmationStream)
	c.Header("Cache-Control", "no-store, no-transform")
	c.Header("X-Accel-Buffering", "no")
	writer := http.NewResponseController(c.Writer)
	ctx, cancel := context.WithCancel(c.Request.Context())
	defer cancel()

	send := func(event roleConfirmationEvent) error {
		data, err := json.Marshal(event)
		if err != nil {
			return err
		}
		if _, err = fmt.Fprintf(c.Writer, "data: %s\n\n", data); err != nil {
			return err
		}
		return writer.Flush()
	}

	ctx = roadmapdomain.WithPreparationProgress(ctx, func(phase roadmapdomain.PreparationPhase) {
		if ctx.Err() == nil && send(roleConfirmationEvent{Phase: phase}) != nil {
			cancel()
		}
	})
	profile, err := h.service.Confirm(ctx, user.ID, user.Role, id)
	status, result := http.StatusOK, response.Envelope{Success: true, Data: profile}
	if err != nil {
		status, result = response.Failure(c, err)
	}
	if ctx.Err() == nil {
		_ = send(roleConfirmationEvent{Status: status, Result: &result})
	}
}
