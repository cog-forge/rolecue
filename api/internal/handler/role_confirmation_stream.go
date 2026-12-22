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
	client := c.Request.Context()
	// The roadmap is generated for the profile, not for this connection: closing or reloading the tab only
	// stops the progress events, and the confirmation still finishes within its own deadline (U25). A second
	// confirmation meanwhile gets ROADMAP_GENERATING from the generation claim.
	ctx, cancel := confirmationContext(client)
	defer cancel()

	gone := false
	send := func(event roleConfirmationEvent) {
		if gone || client.Err() != nil {
			gone = true
			return
		}
		data, err := json.Marshal(event)
		if err == nil {
			_, err = fmt.Fprintf(c.Writer, "data: %s\n\n", data)
		}
		if err == nil {
			err = writer.Flush()
		}
		gone = err != nil
	}

	ctx = roadmapdomain.WithPreparationProgress(ctx, func(phase roadmapdomain.PreparationPhase) {
		send(roleConfirmationEvent{Phase: phase})
	})
	profile, err := h.service.Confirm(ctx, user.ID, user.Role, id)
	status, result := http.StatusOK, response.Envelope{Success: true, Data: profile}
	if err != nil {
		status, result = response.Failure(c, err)
	}
	send(roleConfirmationEvent{Status: status, Result: &result})
}

// confirmationContext keeps the request's values (logger, trace) but not its cancellation, bounded by the
// same deadline the route grants the connection.
func confirmationContext(request context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(request), roadmapWriteDeadline)
}
