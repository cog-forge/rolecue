package handler

import (
	"context"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/businesssettings/domain"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// AdminBusinessSettingsService is the Admin side of the business settings.
type AdminBusinessSettingsService interface {
	Get(ctx context.Context, role string) (domain.Settings, error)
	Save(ctx context.Context, adminID uuid.UUID, role string, expectedVersion int32, values bizsettings.Values) (domain.Settings, error)
}

type AdminBusinessSettingsHandler struct {
	service AdminBusinessSettingsService
	source  bizsettings.Source
}

// NewAdminBusinessSettingsHandler takes the Admin service and the live source the public price read uses.
func NewAdminBusinessSettingsHandler(service AdminBusinessSettingsService, source bizsettings.Source) *AdminBusinessSettingsHandler {
	return &AdminBusinessSettingsHandler{service: service, source: source}
}

// BusinessSettingsView is the Admin response: the values in force (version 0 and the defaults when nothing
// was saved), the defaults, the bound of every field and the last save.
type BusinessSettingsView struct {
	Version       int32                   `json:"version"`
	Values        bizsettings.Values      `json:"values"`
	Defaults      bizsettings.Values      `json:"defaults"`
	Bounds        map[string]domain.Bound `json:"bounds"`
	UpdatedAt     *time.Time              `json:"updated_at"`
	UpdatedByName string                  `json:"updated_by_name"`
}

func businessSettingsView(s domain.Settings) BusinessSettingsView {
	return BusinessSettingsView{Version: s.Version, Values: s.Values, Defaults: s.Defaults, Bounds: s.Bounds, UpdatedAt: s.UpdatedAt, UpdatedByName: s.UpdatedByName}
}

// BusinessSettingsInput is the values of a save. Every field is a pointer so a missing one is refused by name
// instead of being read as zero: a zero price is valid, and an omitted field must never become a free price.
type BusinessSettingsInput struct {
	PracticePriceCoins         *int32 `json:"practice_price_coins"`
	InventorySlotPriceCoins    *int32 `json:"inventory_slot_price_coins"`
	InterviewSlotPriceCoins    *int32 `json:"interview_slot_price_coins"`
	MarketplaceMinPriceCoins   *int32 `json:"marketplace_min_price_coins"`
	MarketplaceMaxPriceCoins   *int32 `json:"marketplace_max_price_coins"`
	CoreQuestions              *int32 `json:"core_questions"`
	FollowUpsPerQuestion       *int32 `json:"follow_ups_per_question"`
	QuestionBankSize           *int32 `json:"question_bank_size"`
	MinQuestionsPerTopic       *int32 `json:"min_questions_per_topic"`
	AbandonedSessionMinutes    *int32 `json:"abandoned_session_minutes"`
	StaleRecordingGraceMinutes *int32 `json:"stale_recording_grace_minutes"`
	ReusableQuestionBankLimit  *int32 `json:"reusable_question_bank_limit"`
	MaxActiveJobPostings       *int32 `json:"max_active_job_postings"`
	DailyAIActionsLimit        *int32 `json:"daily_ai_actions_limit"`
	// AdaptiveInterview turns the early stop on or off (KAN-392). Optional: an older client that does not send
	// it keeps the stop on, its default.
	AdaptiveInterview *bool `json:"adaptive_interview"`
	// ClarificationsPerQuestion and ClarificationsPerSession cap the model rephrasings of a practice Candidate
	// (KAN-414). Optional like AdaptiveInterview: an older client that does not send them keeps the defaults.
	ClarificationsPerQuestion *int32 `json:"clarifications_per_question"`
	ClarificationsPerSession  *int32 `json:"clarifications_per_session"`
	// VoiceInterrupt turns voice interruption on (KAN-419). Optional: an older client that does not send it keeps
	// it off, its default.
	VoiceInterrupt *bool `json:"voice_interrupt_enabled"`
}

// inputSlot pairs one request field with the value it fills.
type inputSlot struct {
	key string
	in  *int32
	out *int32
}

// values returns the complete set, or the key of the first missing field.
func (in BusinessSettingsInput) values() (bizsettings.Values, string) {
	var v bizsettings.Values
	slots := []inputSlot{
		{"practice_price_coins", in.PracticePriceCoins, &v.PracticePriceCoins},
		{"inventory_slot_price_coins", in.InventorySlotPriceCoins, &v.InventorySlotPriceCoins},
		{"interview_slot_price_coins", in.InterviewSlotPriceCoins, &v.InterviewSlotPriceCoins},
		{"marketplace_min_price_coins", in.MarketplaceMinPriceCoins, &v.MarketplaceMinPriceCoins},
		{"marketplace_max_price_coins", in.MarketplaceMaxPriceCoins, &v.MarketplaceMaxPriceCoins},
		{"core_questions", in.CoreQuestions, &v.CoreQuestions},
		{"follow_ups_per_question", in.FollowUpsPerQuestion, &v.FollowUpsPerQuestion},
		{"question_bank_size", in.QuestionBankSize, &v.QuestionBankSize},
		{"min_questions_per_topic", in.MinQuestionsPerTopic, &v.MinQuestionsPerTopic},
		{"abandoned_session_minutes", in.AbandonedSessionMinutes, &v.AbandonedSessionMinutes},
		{"stale_recording_grace_minutes", in.StaleRecordingGraceMinutes, &v.StaleRecordingGraceMinutes},
		{"reusable_question_bank_limit", in.ReusableQuestionBankLimit, &v.ReusableQuestionBankLimit},
		{"max_active_job_postings", in.MaxActiveJobPostings, &v.MaxActiveJobPostings},
		{"daily_ai_actions_limit", in.DailyAIActionsLimit, &v.DailyAIActionsLimit},
	}
	for _, slot := range slots {
		if slot.in == nil {
			return bizsettings.Values{}, slot.key
		}
		*slot.out = *slot.in
	}
	v.AdaptiveInterview = in.AdaptiveInterview == nil || *in.AdaptiveInterview
	v.VoiceInterrupt = in.VoiceInterrupt != nil && *in.VoiceInterrupt
	v.ClarificationsPerQuestion, v.ClarificationsPerSession = bizsettings.DefaultClarificationsPerQuestion, bizsettings.DefaultClarificationsPerSession
	if in.ClarificationsPerQuestion != nil {
		v.ClarificationsPerQuestion = *in.ClarificationsPerQuestion
	}
	if in.ClarificationsPerSession != nil {
		v.ClarificationsPerSession = *in.ClarificationsPerSession
	}
	return v, ""
}

// SaveBusinessSettingsRequest is the body of the save. Both fields are pointers so a missing one differs from
// a zero value; the values are always the complete set.
type SaveBusinessSettingsRequest struct {
	ExpectedVersion *int32                 `json:"expected_version"`
	Values          *BusinessSettingsInput `json:"values"`
}

// Get godoc
// @Summary Get the business settings
// @Description Admin only. Returns the values in force, the defaults, the bound of every setting and who saved the current version. Version 0 with the defaults means nothing was saved yet, and the defaults are the startup configuration (env) and code defaults. The settings cover coin prices, interview content sizes and session lifecycle timeouts; a save applies to what starts after it, within about 10 seconds on every API instance.
// @Tags admin-business-settings
// @Produce json
// @Security SessionCookie
// @Success 200 {object} response.Envelope{data=BusinessSettingsView}
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /admin/business-settings [get]
func (h *AdminBusinessSettingsHandler) Get(c *gin.Context) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	result, err := h.service.Get(c.Request.Context(), user.Role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, businessSettingsView(result))
}

// Put godoc
// @Summary Save the business settings
// @Description Admin only. Trusted Origin required. Appends the next version (versions are never rewritten or deleted, and the saving Administrator is recorded). expected_version is the version the Admin loaded, 0 before the first save; any other current version is 409 BUSINESS_SETTINGS_VERSION_CONFLICT and nothing is written. values is the complete set; every value is a bounded whole number and the marketplace minimum may not exceed its maximum. After the first save the saved values replace the startup configuration for these settings. Prices apply to purchases that start after the save; a posting's interview slots keep the price they were funded at. Unknown fields reject the whole request. Body limit 16 KiB.
// @Tags admin-business-settings
// @Accept json
// @Produce json
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param request body SaveBusinessSettingsRequest true "The complete values and the version they replace"
// @Success 200 {object} response.Envelope{data=BusinessSettingsView}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 409 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /admin/business-settings [put]
func (h *AdminBusinessSettingsHandler) Put(c *gin.Context) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	var req SaveBusinessSettingsRequest
	if !moderationJSON(c, &req) {
		return
	}
	if req.ExpectedVersion == nil || req.Values == nil {
		response.Error(c, apperror.New(apperror.CodeValidation, "expected_version and values are required"))
		return
	}
	values, missing := req.Values.values()
	if missing != "" {
		response.Error(c, apperror.New(apperror.CodeValidation, "values."+missing+" is required"))
		return
	}
	result, err := h.service.Save(c.Request.Context(), user.ID, user.Role, *req.ExpectedVersion, values)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, businessSettingsView(result))
}

// Prices godoc
// @Summary Get the coin prices
// @Description Public, no sign-in. The prices users are charged and the marketplace price range, so the public pages and the signed-in product show the same numbers the API charges: a practice session, one recruitment interview slot, one avatar storage slot, and the lowest and highest price of a marketplace listing.
// @Tags public
// @Produce json
// @Success 200 {object} response.Envelope{data=bizsettings.Prices}
// @Router /public/pricing [get]
func (h *AdminBusinessSettingsHandler) Prices(c *gin.Context) {
	c.Header("Cache-Control", "public, max-age=10")
	response.OK(c, h.source.Current(c.Request.Context()).Prices())
}
