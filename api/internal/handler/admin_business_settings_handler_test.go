package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/admin/businesssettings/domain"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type fakeBusinessSettings struct {
	calls    int
	role     string
	admin    uuid.UUID
	expected int32
	values   bizsettings.Values
	err      error
}

func (f *fakeBusinessSettings) Get(_ context.Context, role string) (domain.Settings, error) {
	f.calls++
	f.role = role
	return domain.Settings{Values: bizsettings.Static{}.Current(context.Background()), Bounds: domain.Bounds()}, f.err
}

func (f *fakeBusinessSettings) Save(_ context.Context, admin uuid.UUID, role string, expected int32, values bizsettings.Values) (domain.Settings, error) {
	f.calls++
	f.admin, f.role, f.expected, f.values = admin, role, expected, values
	return domain.Settings{Version: expected + 1, Values: values, Bounds: domain.Bounds()}, f.err
}

func callBusinessSettings(svc AdminBusinessSettingsService, method, path, contentType, body string, user *authdomain.User) (*httptest.ResponseRecorder, map[string]any) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.Use(func(c *gin.Context) {
		if user != nil {
			c.Set("auth.middleware.currentUser", *user)
		}
		c.Next()
	})
	h := NewAdminBusinessSettingsHandler(svc, bizsettings.Static(bizsettings.Values{PracticePriceCoins: 7, InterviewSlotPriceCoins: 2, InventorySlotPriceCoins: 3, MarketplaceMinPriceCoins: 10, MarketplaceMaxPriceCoins: 900}))
	engine.GET("/admin/business-settings", h.Get)
	engine.PUT("/admin/business-settings", h.Put)
	engine.GET("/public/pricing", h.Prices)
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	recorder := httptest.NewRecorder()
	engine.ServeHTTP(recorder, req)
	var decoded map[string]any
	_ = json.Unmarshal(recorder.Body.Bytes(), &decoded)
	return recorder, decoded
}

const validBusinessBody = `{"expected_version":2,"values":{"practice_price_coins":6,"inventory_slot_price_coins":1,"interview_slot_price_coins":2,` +
	`"marketplace_min_price_coins":1,"marketplace_max_price_coins":500000,"core_questions":4,"follow_ups_per_question":1,` +
	`"question_bank_size":30,"min_questions_per_topic":5,"abandoned_session_minutes":20,"stale_recording_grace_minutes":5,` +
	`"reusable_question_bank_limit":100,"max_active_job_postings":20,"daily_ai_actions_limit":100}}`

func TestBusinessSettingsSavePassesTheAdminVersionAndValues(t *testing.T) {
	admin := uuid.New()
	svc := &fakeBusinessSettings{}
	recorder, _ := callBusinessSettings(svc, http.MethodPut, "/admin/business-settings", "application/json", validBusinessBody, &authdomain.User{ID: admin, Role: "admin"})
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	if svc.admin != admin || svc.role != "admin" || svc.expected != 2 {
		t.Fatalf("service saw admin %s role %s expected %d", svc.admin, svc.role, svc.expected)
	}
	if svc.values.PracticePriceCoins != 6 || svc.values.InterviewSlotPriceCoins != 2 || svc.values.MarketplaceMaxPriceCoins != 500000 ||
		svc.values.CoreQuestions != 4 || svc.values.AbandonedSessionMinutes != 20 {
		t.Fatalf("values = %+v", svc.values)
	}
}

// An omitted field must never be read as zero: zero is a valid price, so it would silently make practice free.
func TestBusinessSettingsSaveRefusesAnOmittedField(t *testing.T) {
	admin := &authdomain.User{ID: uuid.New(), Role: "admin"}
	for _, key := range []string{
		"practice_price_coins", "inventory_slot_price_coins", "interview_slot_price_coins", "marketplace_min_price_coins",
		"marketplace_max_price_coins", "core_questions", "follow_ups_per_question", "question_bank_size",
		"min_questions_per_topic", "abandoned_session_minutes", "stale_recording_grace_minutes",
		"reusable_question_bank_limit", "max_active_job_postings", "daily_ai_actions_limit",
	} {
		t.Run(key, func(t *testing.T) {
			var body map[string]any
			_ = json.Unmarshal([]byte(validBusinessBody), &body)
			delete(body["values"].(map[string]any), key)
			raw, _ := json.Marshal(body)
			svc := &fakeBusinessSettings{}
			recorder, decoded := callBusinessSettings(svc, http.MethodPut, "/admin/business-settings", "application/json", string(raw), admin)
			if recorder.Code != http.StatusBadRequest || svc.calls != 0 {
				t.Fatalf("status = %d calls = %d", recorder.Code, svc.calls)
			}
			if !strings.Contains(recorder.Body.String(), key) {
				t.Fatalf("the error must name %s: %v", key, decoded)
			}
		})
	}
}

func TestBusinessSettingsSaveRefusesMalformedBodiesBeforeTheService(t *testing.T) {
	admin := &authdomain.User{ID: uuid.New(), Role: "admin"}
	cases := []struct{ name, contentType, body string }{
		{"not json content type", "text/plain", validBusinessBody},
		{"empty body", "application/json", ``},
		{"missing expected_version", "application/json", `{"values":{}}`},
		{"missing values", "application/json", `{"expected_version":0}`},
		{"unknown top-level field", "application/json", `{"expected_version":0,"values":{},"x":1}`},
		{"unknown value field", "application/json", strings.Replace(validBusinessBody, `"core_questions":4`, `"core_questions":4,"free_everything":true`, 1)},
		{"text where a number belongs", "application/json", strings.Replace(validBusinessBody, `"practice_price_coins":6`, `"practice_price_coins":"6"`, 1)},
		{"fraction", "application/json", strings.Replace(validBusinessBody, `"practice_price_coins":6`, `"practice_price_coins":6.5`, 1)},
		{"trailing data", "application/json", validBusinessBody + `{}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			svc := &fakeBusinessSettings{}
			recorder, _ := callBusinessSettings(svc, http.MethodPut, "/admin/business-settings", tc.contentType, tc.body, admin)
			if recorder.Code != http.StatusBadRequest || svc.calls != 0 {
				t.Fatalf("status = %d calls = %d", recorder.Code, svc.calls)
			}
		})
	}
}

func TestBusinessSettingsRequireASignedInUser(t *testing.T) {
	svc := &fakeBusinessSettings{}
	for _, method := range []string{http.MethodGet, http.MethodPut} {
		recorder, _ := callBusinessSettings(svc, method, "/admin/business-settings", "application/json", validBusinessBody, nil)
		if recorder.Code != http.StatusUnauthorized || svc.calls != 0 {
			t.Fatalf("%s: status = %d calls = %d", method, recorder.Code, svc.calls)
		}
	}
}

func TestBusinessSettingsServiceErrorsReachTheClient(t *testing.T) {
	cases := map[apperror.Code]int{
		apperror.CodeForbidden:                       http.StatusForbidden,
		apperror.CodeBusinessSettingsVersionConflict: http.StatusConflict,
		apperror.CodeValidation:                      http.StatusBadRequest,
	}
	for code, status := range cases {
		svc := &fakeBusinessSettings{err: apperror.New(code, "x")}
		recorder, _ := callBusinessSettings(svc, http.MethodPut, "/admin/business-settings", "application/json", validBusinessBody, &authdomain.User{ID: uuid.New(), Role: "admin"})
		if recorder.Code != status {
			t.Errorf("%s: status = %d, want %d", code, recorder.Code, status)
		}
	}
}

func TestPublicPricingNeedsNoSignInAndExposesOnlyPricesAndTheMarketplaceRange(t *testing.T) {
	recorder, decoded := callBusinessSettings(&fakeBusinessSettings{}, http.MethodGet, "/public/pricing", "", "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d", recorder.Code)
	}
	data, _ := decoded["data"].(map[string]any)
	if data["practice_coins"] != float64(7) || data["interview_slot_coins"] != float64(2) || data["avatar_slot_coins"] != float64(3) {
		t.Fatalf("data = %v", data)
	}
	if data["marketplace_min_coins"] != float64(10) || data["marketplace_max_coins"] != float64(900) {
		t.Fatalf("marketplace range = %v", data)
	}
	if len(data) != 5 {
		t.Fatalf("only the prices and the marketplace range may be public, got %v", data)
	}
	if recorder.Header().Get("Cache-Control") == "" {
		t.Fatal("the public read must be cacheable")
	}
}

// The clarification caps (KAN-414) are optional on a save: an older client that omits them keeps the defaults,
// and an explicit 0 switches model rephrasing off instead of being read as "missing".
func TestBusinessSettingsSaveReadsTheClarificationCaps(t *testing.T) {
	admin := &authdomain.User{ID: uuid.New(), Role: "admin"}
	svc := &fakeBusinessSettings{}
	recorder, _ := callBusinessSettings(svc, http.MethodPut, "/admin/business-settings", "application/json", validBusinessBody, admin)
	if recorder.Code != http.StatusOK || svc.values.ClarificationsPerQuestion != 2 || svc.values.ClarificationsPerSession != 8 {
		t.Fatalf("omitted: status %d values %d / %d", recorder.Code, svc.values.ClarificationsPerQuestion, svc.values.ClarificationsPerSession)
	}
	var body map[string]any
	_ = json.Unmarshal([]byte(validBusinessBody), &body)
	values := body["values"].(map[string]any)
	values["clarifications_per_question"], values["clarifications_per_session"] = 0, 3
	raw, _ := json.Marshal(body)
	svc = &fakeBusinessSettings{}
	recorder, _ = callBusinessSettings(svc, http.MethodPut, "/admin/business-settings", "application/json", string(raw), admin)
	if recorder.Code != http.StatusOK || svc.values.ClarificationsPerQuestion != 0 || svc.values.ClarificationsPerSession != 3 {
		t.Fatalf("explicit: status %d values %d / %d", recorder.Code, svc.values.ClarificationsPerQuestion, svc.values.ClarificationsPerSession)
	}
}

func TestBusinessSettingsSaveReadsTheVoiceInterruptSwitch(t *testing.T) {
	admin := &authdomain.User{ID: uuid.New(), Role: "admin"}
	svc := &fakeBusinessSettings{}
	recorder, _ := callBusinessSettings(svc, http.MethodPut, "/admin/business-settings", "application/json", validBusinessBody, admin)
	if recorder.Code != http.StatusOK || svc.values.VoiceInterrupt {
		t.Fatalf("omitted: status %d voice interrupt %v, want off", recorder.Code, svc.values.VoiceInterrupt)
	}
	var body map[string]any
	_ = json.Unmarshal([]byte(validBusinessBody), &body)
	body["values"].(map[string]any)["voice_interrupt_enabled"] = true
	raw, _ := json.Marshal(body)
	svc = &fakeBusinessSettings{}
	recorder, _ = callBusinessSettings(svc, http.MethodPut, "/admin/business-settings", "application/json", string(raw), admin)
	if recorder.Code != http.StatusOK || !svc.values.VoiceInterrupt {
		t.Fatalf("explicit: status %d voice interrupt %v, want on", recorder.Code, svc.values.VoiceInterrupt)
	}
}
