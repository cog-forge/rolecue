package handler

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

const readinessCheckTimeout = 2 * time.Second

// ReadinessCheck reports whether the process's required dependencies (such as PostgreSQL) are ready.
type ReadinessCheck func(ctx context.Context) error

type HealthHandler struct {
	readyCheck ReadinessCheck
}

func NewHealthHandler() *HealthHandler {
	return &HealthHandler{}
}

// NewHealthHandlerWithReadiness builds a HealthHandler whose /readyz endpoint runs check.
func NewHealthHandlerWithReadiness(check ReadinessCheck) *HealthHandler {
	return &HealthHandler{readyCheck: check}
}

// Health godoc
// @Summary Check process liveness
// @Description Does not check database or LLM readiness.
// @Tags health
// @Produce json
// @Success 200 {object} map[string]string "status: ok"
// @Router /health [get]
func (h *HealthHandler) Health(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}

// Readyz godoc
// @Summary Check service readiness
// @Description Verifies PostgreSQL connectivity and a clean, applied schema_migrations state.
// @Tags health
// @Produce json
// @Success 200 {object} map[string]string "status: ready"
// @Failure 503 {object} map[string]string "status: unavailable"
// @Router /readyz [get]
func (h *HealthHandler) Readyz(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if h.readyCheck == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"status": "unavailable"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), readinessCheckTimeout)
	defer cancel()
	if err := h.readyCheck(ctx); err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"status": "unavailable"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "ready"})
}
