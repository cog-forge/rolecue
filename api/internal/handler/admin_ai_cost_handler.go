package handler

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
)

// AICostReports reads the spend.
type AICostReports interface {
	Summary(ctx context.Context, f domain.Query) (domain.CostSummary, error)
	Series(ctx context.Context, f domain.Query, bucket, groupBy string) ([]domain.Bucket, error)
	Breakdown(ctx context.Context, f domain.Query, groupBy string) ([]domain.Group, error)
	Calls(ctx context.Context, f domain.Query, page, pageSize int) (domain.CallPage, error)
	Call(ctx context.Context, id uuid.UUID) (domain.CallDetail, error)
	Export(ctx context.Context, f domain.Query) ([]domain.ExportRow, error)
	Forecast(ctx context.Context) (domain.Forecast, error)
	ThresholdVND(ctx context.Context, t domain.Threshold) (domain.Threshold, error)
}

// AICostAlerts owns the monthly threshold.
type AICostAlerts interface {
	Threshold(ctx context.Context) (domain.Threshold, error)
	SetThreshold(ctx context.Context, adminID uuid.UUID, usd *string) (domain.Threshold, error)
	List(ctx context.Context) ([]domain.Alert, error)
}

// AICostConfig owns prices, exchange rates, free quotas and reconciliations.
type AICostConfig interface {
	Prices(ctx context.Context) ([]domain.Price, error)
	AddPrice(ctx context.Context, adminID uuid.UUID, in domain.PriceInput) (domain.Price, error)
	Recalculate(ctx context.Context, adminID uuid.UUID, from time.Time, provider, model *string) (domain.RepriceRun, error)
	RepriceRuns(ctx context.Context) ([]domain.RepriceRun, error)
	FXRates(ctx context.Context) ([]domain.FXRate, error)
	AddFXRate(ctx context.Context, adminID uuid.UUID, in domain.FXInput) (domain.FXRate, error)
	Quotas(ctx context.Context) ([]domain.Quota, error)
	SetQuota(ctx context.Context, adminID uuid.UUID, in domain.QuotaInput) ([]domain.Quota, error)
	Reconciliations(ctx context.Context) ([]domain.Reconciliation, error)
	AddReconciliation(ctx context.Context, adminID uuid.UUID, in domain.ReconciliationInput) (domain.Reconciliation, error)
}

// AdminAICostHandler is the Admin view of what the AI providers cost (KAN-396). The router puts it behind the
// Admin role.
type AdminAICostHandler struct {
	reports AICostReports
	alerts  AICostAlerts
	config  AICostConfig
}

func NewAdminAICostHandler(reports AICostReports, alerts AICostAlerts, config AICostConfig) *AdminAICostHandler {
	return &AdminAICostHandler{reports: reports, alerts: alerts, config: config}
}

// Register adds the routes under the group.
func (h *AdminAICostHandler) Register(g *gin.RouterGroup) {
	g.GET("/summary", h.Summary)
	g.GET("/series", h.Series)
	g.GET("/breakdown", h.Breakdown)
	g.GET("/calls", h.Calls)
	g.GET("/calls/:id", h.Call)
	g.GET("/export.csv", h.Export)
	g.GET("/forecast", h.Forecast)
	g.GET("/threshold", h.Threshold)
	g.PUT("/threshold", h.SetThreshold)
	g.GET("/alerts", h.Alerts)
	g.GET("/prices", h.Prices)
	g.POST("/prices", h.AddPrice)
	g.POST("/prices/recalculate", h.Recalculate)
	g.GET("/prices/recalculations", h.RepriceRuns)
	g.GET("/fx-rates", h.FXRates)
	g.POST("/fx-rates", h.AddFXRate)
	g.GET("/quotas", h.Quotas)
	g.PUT("/quotas", h.SetQuota)
	g.GET("/reconciliations", h.Reconciliations)
	g.POST("/reconciliations", h.AddReconciliation)
}

const (
	maxAICostRange = 366 * 24 * time.Hour
	maxAICostBody  = 16 << 10
	dateLayout     = "2006-01-02"
)

func badRequest(c *gin.Context, message string) {
	response.Error(c, apperror.New(apperror.CodeValidation, message))
}

// reply writes the result of a service call.
func reply[T any](c *gin.Context, data T, err error) {
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, data)
}

func parseInstant(v string) (time.Time, error) {
	if t, err := time.Parse(time.RFC3339, v); err == nil {
		return t.UTC(), nil
	}
	return time.Parse(dateLayout, v)
}

// aiCostFilter reads the shared query. Without a range it is the current UTC month up to now.
func aiCostFilter(c *gin.Context) (domain.Query, bool) {
	now := time.Now().UTC()
	f := domain.Query{
		From: time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC), To: now,
		Provider: c.Query("provider"), Model: c.Query("model"), Task: c.Query("task"),
	}
	for name, into := range map[string]*time.Time{"from": &f.From, "to": &f.To} {
		if v := c.Query(name); v != "" {
			t, err := parseInstant(v)
			if err != nil {
				badRequest(c, name+" must be a date or an RFC 3339 time")
				return f, false
			}
			*into = t
		}
	}
	if !f.From.Before(f.To) || f.To.Sub(f.From) > maxAICostRange {
		badRequest(c, "from must be before to, at most 366 days apart")
		return f, false
	}
	if v := c.Query("interview_id"); v != "" {
		id, err := uuid.Parse(v)
		if err != nil {
			badRequest(c, "interview_id must be a UUID")
			return f, false
		}
		f.InterviewID = id
	}
	return f, true
}

// aiCostBody decodes a small JSON body.
func aiCostBody(c *gin.Context, into any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, maxAICostBody)).Decode(into); err != nil {
		badRequest(c, "the request body is not valid JSON")
		return false
	}
	return true
}

func aiCostAdmin(c *gin.Context) (uuid.UUID, bool) {
	id, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
	}
	return id, ok
}

// Summary godoc
// @Summary AI spend overview
// @Description Admin only. Estimated spend of the filtered range (default: this UTC month), the previous period of the same elapsed length, completeness counts and the reconciled amount when bills cover the range. Money is decimal text; VND is null when a rate is missing.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Param from query string false "Date or RFC 3339, inclusive"
// @Param to query string false "Date or RFC 3339, exclusive"
// @Param provider query string false "Provider"
// @Param model query string false "Model"
// @Param task query string false "Task"
// @Param interview_id query string false "Interview session ID"
// @Success 200 {object} response.Envelope{data=domain.CostSummary}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Router /admin/ai-costs/summary [get]
func (h *AdminAICostHandler) Summary(c *gin.Context) {
	if f, ok := aiCostFilter(c); ok {
		data, err := h.reports.Summary(c.Request.Context(), f)
		reply(c, data, err)
	}
}

// Series godoc
// @Summary AI spend per day or week
// @Description Admin only.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Param bucket query string false "day (default) or week"
// @Param group_by query string false "provider (default), task or model"
// @Success 200 {object} response.Envelope{data=map[string][]domain.Bucket}
// @Router /admin/ai-costs/series [get]
func (h *AdminAICostHandler) Series(c *gin.Context) {
	if f, ok := aiCostFilter(c); ok {
		buckets, err := h.reports.Series(c.Request.Context(), f, c.DefaultQuery("bucket", "day"), c.DefaultQuery("group_by", "provider"))
		reply(c, gin.H{"buckets": buckets}, err)
	}
}

// Breakdown godoc
// @Summary AI spend by group
// @Description Admin only. Largest first.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Param group_by query string false "provider (default), model, task, interview or meter"
// @Success 200 {object} response.Envelope{data=map[string][]domain.Group}
// @Router /admin/ai-costs/breakdown [get]
func (h *AdminAICostHandler) Breakdown(c *gin.Context) {
	if f, ok := aiCostFilter(c); ok {
		rows, err := h.reports.Breakdown(c.Request.Context(), f, c.DefaultQuery("group_by", "provider"))
		reply(c, gin.H{"rows": rows}, err)
	}
}

// Calls godoc
// @Summary AI provider calls
// @Description Admin only. Every attempt, newest first; retries and fallbacks of one task share operation_id.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Param page query int false "Page, from 1"
// @Param page_size query int false "1 to 200, default 50"
// @Success 200 {object} response.Envelope{data=domain.CallPage}
// @Router /admin/ai-costs/calls [get]
func (h *AdminAICostHandler) Calls(c *gin.Context) {
	f, ok := aiCostFilter(c)
	if !ok {
		return
	}
	page, errPage := strconv.Atoi(c.DefaultQuery("page", "1"))
	size, errSize := strconv.Atoi(c.DefaultQuery("page_size", "50"))
	if errPage != nil || errSize != nil {
		badRequest(c, "page and page_size must be numbers")
		return
	}
	data, err := h.reports.Calls(c.Request.Context(), f, page, size)
	reply(c, data, err)
}

// Call godoc
// @Summary One AI provider call with its meters
// @Description Admin only.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Param id path string true "Call ID"
// @Success 200 {object} response.Envelope{data=domain.CallDetail}
// @Failure 404 {object} response.Envelope
// @Router /admin/ai-costs/calls/{id} [get]
func (h *AdminAICostHandler) Call(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		badRequest(c, "id must be a UUID")
		return
	}
	data, err := h.reports.Call(c.Request.Context(), id)
	reply(c, data, err)
}

// csvText keeps a spreadsheet from reading free text as a formula.
func csvText(v string) string {
	if v != "" && strings.ContainsRune("=+-@\t\r", rune(v[0])) {
		return "'" + v
	}
	return v
}

// Export godoc
// @Summary AI provider calls as CSV
// @Description Admin only. The calls of the filtered range, at most 50000.
// @Tags admin-ai-costs
// @Produce text/csv
// @Security SessionCookie
// @Success 200 {string} string "CSV"
// @Router /admin/ai-costs/export.csv [get]
func (h *AdminAICostHandler) Export(c *gin.Context) {
	f, ok := aiCostFilter(c)
	if !ok {
		return
	}
	rows, err := h.reports.Export(c.Request.Context(), f)
	if err != nil {
		response.Error(c, err)
		return
	}
	var buffer bytes.Buffer
	w := csv.NewWriter(&buffer)
	_ = w.Write([]string{"sent_at", "task", "provider", "model", "status", "cost_usd", "cost_vnd", "vnd_per_usd", "fx_source", "basis", "interview_id"})
	for _, row := range rows {
		interview := ""
		if row.InterviewID != nil {
			interview = row.InterviewID.String()
		}
		_ = w.Write([]string{row.SentAt.UTC().Format(time.RFC3339), csvText(row.Task), csvText(row.Provider), csvText(row.Model), row.Status,
			deref(row.CostUSD), csvVND(row), row.VNDPerUSD, csvText(row.FXSource), row.Basis, interview})
	}
	w.Flush()
	if err := w.Error(); err != nil {
		response.Error(c, apperror.Wrap(apperror.CodeInternal, "could not write the CSV", err))
		return
	}
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="ai-costs-%s-%s.csv"`, f.From.Format(dateLayout), f.To.Format(dateLayout)))
	c.Data(http.StatusOK, "text/csv; charset=utf-8", buffer.Bytes())
}

func deref(v *string) string {
	if v == nil {
		return ""
	}
	return *v
}

// csvVND is the row's VND, computed from its rate when the report did not carry it.
func csvVND(row domain.ExportRow) string {
	if row.CostVND != nil {
		return *row.CostVND
	}
	usd, okUSD := new(big.Rat).SetString(deref(row.CostUSD))
	rate, okRate := new(big.Rat).SetString(row.VNDPerUSD)
	if !okUSD || !okRate {
		return ""
	}
	return new(big.Rat).Mul(usd, rate).FloatString(10)
}

// Forecast godoc
// @Summary Projection of this month at today's pace
// @Description Admin only.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=domain.Forecast}
// @Router /admin/ai-costs/forecast [get]
func (h *AdminAICostHandler) Forecast(c *gin.Context) {
	data, err := h.reports.Forecast(c.Request.Context())
	reply(c, data, err)
}

func (h *AdminAICostHandler) threshold(c *gin.Context, t domain.Threshold, err error) {
	if err == nil {
		t, err = h.reports.ThresholdVND(c.Request.Context(), t)
	}
	reply(c, t, err)
}

// Threshold godoc
// @Summary The monthly alert threshold
// @Description Admin only.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=domain.Threshold}
// @Router /admin/ai-costs/threshold [get]
func (h *AdminAICostHandler) Threshold(c *gin.Context) {
	t, err := h.alerts.Threshold(c.Request.Context())
	h.threshold(c, t, err)
}

// SetThreshold godoc
// @Summary Save the monthly alert threshold
// @Description Admin only. Trusted Origin required. usd is a positive amount with at most two decimals, or null to turn alerts off. It only alerts; nothing is blocked.
// @Tags admin-ai-costs
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param request body object true "{usd: string|null}"
// @Success 200 {object} response.Envelope{data=domain.Threshold}
// @Router /admin/ai-costs/threshold [put]
func (h *AdminAICostHandler) SetThreshold(c *gin.Context) {
	// RawMessage tells an explicit null (alerts off) from a field that was left out.
	var body struct {
		USD json.RawMessage `json:"usd"`
	}
	var usd *string
	if !aiCostBody(c, &body) {
		return
	}
	if len(body.USD) == 0 || json.Unmarshal(body.USD, &usd) != nil {
		badRequest(c, "usd is required: an amount as text, or null to turn alerts off")
		return
	}
	adminID, ok := aiCostAdmin(c)
	if !ok {
		return
	}
	t, err := h.alerts.SetThreshold(c.Request.Context(), adminID, usd)
	h.threshold(c, t, err)
}

// Alerts godoc
// @Summary Raised cost alerts
// @Description Admin only.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=[]domain.Alert}
// @Router /admin/ai-costs/alerts [get]
func (h *AdminAICostHandler) Alerts(c *gin.Context) {
	data, err := h.alerts.List(c.Request.Context())
	reply(c, data, err)
}

// Prices godoc
// @Summary Price versions
// @Description Admin only.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=[]domain.Price}
// @Router /admin/ai-costs/prices [get]
func (h *AdminAICostHandler) Prices(c *gin.Context) {
	data, err := h.config.Prices(c.Request.Context())
	reply(c, data, err)
}

// AddPrice godoc
// @Summary Add a price version
// @Description Admin only. Trusted Origin required. Prices calls that had no price; priced calls change only through recalculate.
// @Tags admin-ai-costs
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param request body object true "{provider, model, meter, unit_size, usd, effective_from}"
// @Success 200 {object} response.Envelope{data=domain.Price}
// @Router /admin/ai-costs/prices [post]
func (h *AdminAICostHandler) AddPrice(c *gin.Context) {
	var body struct {
		Provider      string `json:"provider"`
		Model         string `json:"model"`
		Meter         string `json:"meter"`
		UnitSize      int64  `json:"unit_size"`
		USD           string `json:"usd"`
		EffectiveFrom string `json:"effective_from"`
	}
	if !aiCostBody(c, &body) {
		return
	}
	from, err := parseInstant(body.EffectiveFrom)
	if err != nil {
		badRequest(c, "effective_from must be a date or an RFC 3339 time")
		return
	}
	if adminID, ok := aiCostAdmin(c); ok {
		data, err := h.config.AddPrice(c.Request.Context(), adminID, domain.PriceInput{
			Provider: body.Provider, Model: body.Model, Meter: body.Meter, UnitSize: body.UnitSize, USD: body.USD, EffectiveFrom: from,
		})
		reply(c, data, err)
	}
}

// Recalculate godoc
// @Summary Price past calls again
// @Description Admin only. Trusted Origin required. Applies the price in force when each call was sent, from a date, optionally for one provider or model; the run is recorded.
// @Tags admin-ai-costs
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param request body object true "{from, provider?, model?}"
// @Success 200 {object} response.Envelope{data=domain.RepriceRun}
// @Router /admin/ai-costs/prices/recalculate [post]
func (h *AdminAICostHandler) Recalculate(c *gin.Context) {
	var body struct {
		From     string  `json:"from"`
		Provider *string `json:"provider"`
		Model    *string `json:"model"`
	}
	if !aiCostBody(c, &body) {
		return
	}
	from, err := parseInstant(body.From)
	if err != nil {
		badRequest(c, "from must be a date or an RFC 3339 time")
		return
	}
	if adminID, ok := aiCostAdmin(c); ok {
		data, err := h.config.Recalculate(c.Request.Context(), adminID, from, body.Provider, body.Model)
		reply(c, data, err)
	}
}

// RepriceRuns godoc
// @Summary Past recalculations
// @Description Admin only.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=[]domain.RepriceRun}
// @Router /admin/ai-costs/prices/recalculations [get]
func (h *AdminAICostHandler) RepriceRuns(c *gin.Context) {
	data, err := h.config.RepriceRuns(c.Request.Context())
	reply(c, data, err)
}

// FXRates godoc
// @Summary Exchange rates
// @Description Admin only.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=[]domain.FXRate}
// @Router /admin/ai-costs/fx-rates [get]
func (h *AdminAICostHandler) FXRates(c *gin.Context) {
	data, err := h.config.FXRates(c.Request.Context())
	reply(c, data, err)
}

// AddFXRate godoc
// @Summary Add an exchange rate
// @Description Admin only. Trusted Origin required.
// @Tags admin-ai-costs
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param request body object true "{vnd_per_usd, effective_at, source}"
// @Success 200 {object} response.Envelope{data=domain.FXRate}
// @Router /admin/ai-costs/fx-rates [post]
func (h *AdminAICostHandler) AddFXRate(c *gin.Context) {
	var body struct {
		VNDPerUSD   string `json:"vnd_per_usd"`
		EffectiveAt string `json:"effective_at"`
		Source      string `json:"source"`
	}
	if !aiCostBody(c, &body) {
		return
	}
	at, err := parseInstant(body.EffectiveAt)
	if err != nil {
		badRequest(c, "effective_at must be a date or an RFC 3339 time")
		return
	}
	if adminID, ok := aiCostAdmin(c); ok {
		data, err := h.config.AddFXRate(c.Request.Context(), adminID, domain.FXInput{VNDPerUSD: body.VNDPerUSD, EffectiveAt: at, Source: body.Source})
		reply(c, data, err)
	}
}

// Quotas godoc
// @Summary Free allowances and what this environment used
// @Description Admin only.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=[]domain.Quota}
// @Router /admin/ai-costs/quotas [get]
func (h *AdminAICostHandler) Quotas(c *gin.Context) {
	data, err := h.config.Quotas(c.Request.Context())
	reply(c, data, err)
}

// SetQuota godoc
// @Summary Save a free allowance
// @Description Admin only. Trusted Origin required. Shown only; nothing is blocked.
// @Tags admin-ai-costs
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param request body object true "{provider, meter, period, limit}"
// @Success 200 {object} response.Envelope{data=[]domain.Quota}
// @Router /admin/ai-costs/quotas [put]
func (h *AdminAICostHandler) SetQuota(c *gin.Context) {
	var body struct {
		Provider string `json:"provider"`
		Meter    string `json:"meter"`
		Period   string `json:"period"`
		Limit    string `json:"limit"`
	}
	if !aiCostBody(c, &body) {
		return
	}
	if adminID, ok := aiCostAdmin(c); ok {
		data, err := h.config.SetQuota(c.Request.Context(), adminID, domain.QuotaInput{Provider: body.Provider, Meter: body.Meter, Period: body.Period, Limit: body.Limit})
		reply(c, data, err)
	}
}

// Reconciliations godoc
// @Summary Billed amounts recorded by the Admin
// @Description Admin only.
// @Tags admin-ai-costs
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=[]domain.Reconciliation}
// @Router /admin/ai-costs/reconciliations [get]
func (h *AdminAICostHandler) Reconciliations(c *gin.Context) {
	data, err := h.config.Reconciliations(c.Request.Context())
	reply(c, data, err)
}

// AddReconciliation godoc
// @Summary Record a billed amount
// @Description Admin only. Trusted Origin required.
// @Tags admin-ai-costs
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param request body object true "{provider, resource, period_start, period_end, amount, currency, vnd_per_usd?, environment_only, source, difference_reason}"
// @Success 200 {object} response.Envelope{data=domain.Reconciliation}
// @Router /admin/ai-costs/reconciliations [post]
func (h *AdminAICostHandler) AddReconciliation(c *gin.Context) {
	var body struct {
		Provider         string  `json:"provider"`
		Resource         string  `json:"resource"`
		PeriodStart      string  `json:"period_start"`
		PeriodEnd        string  `json:"period_end"`
		Amount           string  `json:"amount"`
		Currency         string  `json:"currency"`
		VNDPerUSD        *string `json:"vnd_per_usd"`
		EnvironmentOnly  bool    `json:"environment_only"`
		Source           string  `json:"source"`
		DifferenceReason string  `json:"difference_reason"`
	}
	if !aiCostBody(c, &body) {
		return
	}
	start, errStart := time.Parse(dateLayout, body.PeriodStart)
	end, errEnd := time.Parse(dateLayout, body.PeriodEnd)
	if errStart != nil || errEnd != nil {
		badRequest(c, "period_start and period_end must be dates (YYYY-MM-DD)")
		return
	}
	if adminID, ok := aiCostAdmin(c); ok {
		data, err := h.config.AddReconciliation(c.Request.Context(), adminID, domain.ReconciliationInput{
			Provider: body.Provider, Resource: body.Resource, PeriodStart: start, PeriodEnd: end, Amount: body.Amount, Currency: body.Currency,
			VNDPerUSD: body.VNDPerUSD, EnvironmentOnly: body.EnvironmentOnly, Source: body.Source, DifferenceReason: body.DifferenceReason,
		})
		reply(c, data, err)
	}
}
