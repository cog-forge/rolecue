package handler

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// QBank2Handler serves the Question Bank 2.0 endpoints (spec/SPEC-question-bank-v2.md §10).
type QBank2Handler struct {
	svc *qbank2.Service
}

// NewQBank2Handler builds the handler.
func NewQBank2Handler(svc *qbank2.Service) *QBank2Handler { return &QBank2Handler{svc: svc} }

func qb2Bad(c *gin.Context, msg string) {
	response.Error(c, apperror.New(apperror.CodeValidation, msg))
}

func qb2UUID(c *gin.Context, name string) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param(name))
	if err != nil {
		response.Error(c, apperror.New(apperror.CodeReusableQuestionNotFound, "not found"))
		return uuid.Nil, false
	}
	return id, true
}

// ---- search, fields, filters ----

func (h *QBank2Handler) Search(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var req qbank2.SearchRequest
	if !decodeStrictJSON(c, reusableBankPreviewBodyLimit, &req) {
		return
	}
	res, err := h.svc.SearchItems(c.Request.Context(), userID, role, req)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, res)
}

func (h *QBank2Handler) Fields(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	fields, err := h.svc.Fields(c.Request.Context(), userID, role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"fields": fields})
}

func (h *QBank2Handler) SetPinned(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var req struct {
		Keys []string `json:"keys"`
	}
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &req) {
		return
	}
	if err := h.svc.SetPinnedFields(c.Request.Context(), userID, role, req.Keys); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *QBank2Handler) FieldOptions(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var filter qbank2.Node
	if raw := c.Query("filter"); raw != "" {
		b, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(raw, "="))
		if err != nil || json.Unmarshal(b, &filter) != nil {
			qb2Bad(c, "invalid filter")
			return
		}
	}
	res, err := h.svc.Options(c.Request.Context(), userID, role, c.Param("key"), c.Query("search"), filter)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, res)
}

func (h *QBank2Handler) RQLParse(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var req struct {
		Query string `json:"query"`
	}
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &req) {
		return
	}
	res, err := h.svc.ParseRQL(c.Request.Context(), userID, role, req.Query)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, res)
}

func (h *QBank2Handler) RQLSuggest(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	pos := -1
	if p := c.Query("pos"); p != "" {
		n := 0
		for _, ch := range p {
			if ch < '0' || ch > '9' || n > 100000 {
				qb2Bad(c, "invalid pos")
				return
			}
			n = n*10 + int(ch-'0')
		}
		pos = n
	}
	res, err := h.svc.SuggestRQL(c.Request.Context(), userID, role, c.Query("q"), pos)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"suggestions": res})
}

// ---- saved filters ----

type savedFilterBody struct {
	Name      string          `json:"name"`
	Filter    json.RawMessage `json:"filter"`
	Sort      json.RawMessage `json:"sort"`
	Columns   json.RawMessage `json:"columns"`
	IsStarred *bool           `json:"is_starred"`
}

func (b savedFilterBody) input() qbank2.SavedFilterInput {
	return qbank2.SavedFilterInput{Name: b.Name, Filter: b.Filter, Sort: b.Sort, Columns: b.Columns, IsStarred: b.IsStarred}
}

func (h *QBank2Handler) ListSavedFilters(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	items, err := h.svc.ListSavedFilters(c.Request.Context(), userID, role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"filters": items})
}

func (h *QBank2Handler) CreateSavedFilter(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var b savedFilterBody
	if !decodeStrictJSON(c, reusableBankPreviewBodyLimit, &b) {
		return
	}
	f, err := h.svc.CreateSavedFilter(c.Request.Context(), userID, role, b.input())
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, f)
}

func (h *QBank2Handler) UpdateSavedFilter(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	var b savedFilterBody
	if !decodeStrictJSON(c, reusableBankPreviewBodyLimit, &b) {
		return
	}
	f, err := h.svc.UpdateSavedFilter(c.Request.Context(), userID, role, id, b.input())
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, f)
}

func (h *QBank2Handler) DeleteSavedFilter(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	if err := h.svc.DeleteSavedFilter(c.Request.Context(), userID, role, id); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// ---- labels ----

type labelBody struct {
	Name        *string         `json:"name"`
	Color       *string         `json:"color"`
	Description json.RawMessage `json:"description"`
	Archived    *bool           `json:"archived"`
}

func (h *QBank2Handler) ListLabels(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	items, err := h.svc.ListLabels(c.Request.Context(), userID, role, c.Query("include_archived") == "true")
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"labels": items})
}

func (h *QBank2Handler) createLabel(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var b labelBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	if b.Name == nil {
		qb2Bad(c, "name is required")
		return
	}
	color := ""
	if b.Color != nil {
		color = *b.Color
	}
	var desc *string
	if len(b.Description) > 0 {
		_ = json.Unmarshal(b.Description, &desc)
	}
	l, err := h.svc.CreateLabel(c.Request.Context(), userID, role, *b.Name, color, desc)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, l)
}

func (h *QBank2Handler) CreateLabel(c *gin.Context)      { h.createLabel(c) }
func (h *QBank2Handler) AdminCreateLabel(c *gin.Context) { h.createLabel(c) }

func (h *QBank2Handler) updateLabel(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	var b labelBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	in := qbank2.LabelInput{Name: b.Name, Color: b.Color, Archived: b.Archived}
	if b.Description != nil {
		in.SetDesc = true
		_ = json.Unmarshal(b.Description, &in.Description)
	}
	l, err := h.svc.UpdateLabel(c.Request.Context(), userID, role, id, in)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, l)
}

func (h *QBank2Handler) UpdateLabel(c *gin.Context)      { h.updateLabel(c) }
func (h *QBank2Handler) AdminUpdateLabel(c *gin.Context) { h.updateLabel(c) }

func (h *QBank2Handler) AdminListLabels(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	if role != "admin" {
		response.Error(c, apperror.New(apperror.CodeForbidden, "administrator access required"))
		return
	}
	items, err := h.svc.ListLabels(c.Request.Context(), uuid.Nil, "recruiter", true)
	if err != nil {
		response.Error(c, err)
		return
	}
	system := make([]qbank2.Label, 0, len(items))
	for _, l := range items {
		if l.System {
			system = append(system, l)
		}
	}
	response.OK(c, gin.H{"labels": system})
}

// ---- custom field definitions ----

type fieldBody struct {
	Key      string               `json:"key"`
	Name     string               `json:"name"`
	Type     string               `json:"type"`
	Options  []qbank2.FieldOption `json:"options"`
	Required bool                 `json:"required"`
	Archived *bool                `json:"archived"`
	Position *int                 `json:"position"`
}

func (b fieldBody) input() qbank2.FieldDefInput {
	return qbank2.FieldDefInput{Key: b.Key, Name: b.Name, Type: b.Type, Options: b.Options, Required: b.Required, Archived: b.Archived, Position: b.Position}
}

func (h *QBank2Handler) ListFieldDefs(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	items, err := h.svc.ListFieldDefinitions(c.Request.Context(), userID, role, c.Query("include_archived") == "true")
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"fields": items})
}

func (h *QBank2Handler) createField(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var b fieldBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	d, err := h.svc.CreateFieldDefinition(c.Request.Context(), userID, role, b.input())
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, d)
}

func (h *QBank2Handler) CreateFieldDef(c *gin.Context)      { h.createField(c) }
func (h *QBank2Handler) AdminCreateFieldDef(c *gin.Context) { h.createField(c) }

func (h *QBank2Handler) updateField(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	var b fieldBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	d, err := h.svc.UpdateFieldDefinition(c.Request.Context(), userID, role, id, b.input())
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, d)
}

func (h *QBank2Handler) UpdateFieldDef(c *gin.Context)      { h.updateField(c) }
func (h *QBank2Handler) AdminUpdateFieldDef(c *gin.Context) { h.updateField(c) }

func (h *QBank2Handler) AdminListFieldDefs(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	if role != "admin" {
		response.Error(c, apperror.New(apperror.CodeForbidden, "administrator access required"))
		return
	}
	items, err := h.svc.ListFieldDefinitions(c.Request.Context(), uuid.Nil, "recruiter", true)
	if err != nil {
		response.Error(c, err)
		return
	}
	system := make([]qbank2.FieldDefinition, 0, len(items))
	for _, d := range items {
		if d.System {
			system = append(system, d)
		}
	}
	response.OK(c, gin.H{"fields": system})
}

// ---- work item ----

func (h *QBank2Handler) Get(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	item, err := h.svc.Get(c.Request.Context(), userID, role, c.Param("id"))
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, item)
}

type patchBody struct {
	ExpectedUpdatedAt *time.Time      `json:"expected_updated_at"`
	Content           *string         `json:"content"`
	ExpectedAnswer    json.RawMessage `json:"expected_answer"`
	RubricID          json.RawMessage `json:"rubric_id"`
	TopicID           json.RawMessage `json:"topic_id"`
	LevelID           json.RawMessage `json:"level_id"`
	Difficulty        json.RawMessage `json:"difficulty"`
	QuestionType      json.RawMessage `json:"question_type"`
	StatusKey         json.RawMessage `json:"status_key" swaggertype:"string"`
	LabelIDs          json.RawMessage `json:"label_ids"`
	AnswerTime        json.RawMessage `json:"answer_time_seconds"`
	Probes            json.RawMessage `json:"follow_up_probes"`
	RedFlags          json.RawMessage `json:"red_flags"`
	PrivateNotes      json.RawMessage `json:"private_notes"`
	Clarification     json.RawMessage `json:"clarification"`
	CustomFields      map[string]any  `json:"custom_fields"`
	IsActive          *bool           `json:"is_active"`
	ArchiveReason     *string         `json:"archive_reason"`
	ArchiveNote       *string         `json:"archive_note"`
}

func (b patchBody) input() (qbank2.PatchInput, string) {
	in := qbank2.PatchInput{Content: b.Content, CustomFields: b.CustomFields, IsActive: b.IsActive, ArchiveReason: b.ArchiveReason, ArchiveNote: b.ArchiveNote}
	if b.ExpectedUpdatedAt != nil {
		in.ExpectedUpdatedAt = *b.ExpectedUpdatedAt
	}
	dec := func(raw json.RawMessage, set *bool, dst any, name string) string {
		if raw == nil {
			return ""
		}
		*set = true
		if json.Unmarshal(raw, dst) != nil {
			return "invalid " + name
		}
		return ""
	}
	for _, e := range []string{
		dec(b.ExpectedAnswer, &in.SetExpectedAnswer, &in.ExpectedAnswer, "expected_answer"),
		dec(b.RubricID, &in.SetRubric, &in.RubricID, "rubric_id"),
		dec(b.TopicID, &in.SetTopic, &in.TopicID, "topic_id"),
		dec(b.LevelID, &in.SetLevel, &in.LevelID, "level_id"),
		dec(b.Difficulty, &in.SetDifficulty, &in.Difficulty, "difficulty"),
		dec(b.QuestionType, &in.SetQuestionType, &in.QuestionType, "question_type"),
		dec(b.StatusKey, &in.SetStatus, &in.StatusKey, "status_key"),
		dec(b.LabelIDs, &in.SetLabels, &in.LabelIDs, "label_ids"),
		dec(b.AnswerTime, &in.SetAnswerTime, &in.AnswerTime, "answer_time_seconds"),
		dec(b.Probes, &in.SetProbes, &in.Probes, "follow_up_probes"),
		dec(b.RedFlags, &in.SetRedFlags, &in.RedFlags, "red_flags"),
		dec(b.PrivateNotes, &in.SetNotes, &in.Notes, "private_notes"),
		dec(b.Clarification, &in.SetClarification, &in.Clarification, "clarification"),
	} {
		if e != "" {
			return in, e
		}
	}
	return in, ""
}

func (h *QBank2Handler) Patch(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	var b patchBody
	if !decodeStrictJSON(c, reusableBankPreviewBodyLimit, &b) {
		return
	}
	in, bad := b.input()
	if bad != "" {
		qb2Bad(c, bad)
		return
	}
	item, err := h.svc.Patch(c.Request.Context(), userID, role, id, in)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, item)
}

func (h *QBank2Handler) Events(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	items, err := h.svc.Events(c.Request.Context(), userID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"events": items})
}

func (h *QBank2Handler) Versions(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	items, err := h.svc.Versions(c.Request.Context(), userID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"versions": items})
}

func (h *QBank2Handler) Revert(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	n := 0
	for _, ch := range c.Param("version") {
		if ch < '0' || ch > '9' || n > 100000 {
			qb2Bad(c, "invalid version")
			return
		}
		n = n*10 + int(ch-'0')
	}
	var b struct {
		ExpectedUpdatedAt time.Time `json:"expected_updated_at"`
	}
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	item, err := h.svc.Revert(c.Request.Context(), userID, role, id, n, b.ExpectedUpdatedAt)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, item)
}

func (h *QBank2Handler) Links(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	items, err := h.svc.Links(c.Request.Context(), userID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"links": items})
}

func (h *QBank2Handler) AddLink(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	var b struct {
		To   string `json:"to"`
		Type string `json:"type"`
	}
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	if err := h.svc.AddLink(c.Request.Context(), userID, role, id, b.To, b.Type); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *QBank2Handler) RemoveLink(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	linkID, ok := qb2UUID(c, "linkId")
	if !ok {
		return
	}
	if err := h.svc.RemoveLink(c.Request.Context(), userID, role, linkID); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *QBank2Handler) RestoreVariant(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	var b struct {
		Content string `json:"content"`
	}
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	item, err := h.svc.RestoreAsVariant(c.Request.Context(), userID, role, id, b.Content)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, item)
}

// ---- bulk ----

type bulkBody struct {
	Items        []qbank2.BulkItem `json:"items"`
	Reason       *string           `json:"reason"`
	Note         *string           `json:"note"`
	AddLabels    []uuid.UUID       `json:"add_labels"`
	RemoveLabels []uuid.UUID       `json:"remove_labels"`
	Difficulty   json.RawMessage   `json:"difficulty"`
	LevelID      json.RawMessage   `json:"level_id"`
	QuestionType json.RawMessage   `json:"question_type"`
	StatusKey    json.RawMessage   `json:"status_key"`
}

func (h *QBank2Handler) bulk(c *gin.Context, run func(ctx *gin.Context, userID uuid.UUID, role string, b bulkBody) (qbank2.BulkResult, error)) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var b bulkBody
	if !decodeStrictJSON(c, reusableBankPreviewBodyLimit, &b) {
		return
	}
	res, err := run(c, userID, role, b)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, res)
}

func (h *QBank2Handler) BulkArchive(c *gin.Context) {
	h.bulk(c, func(c *gin.Context, u uuid.UUID, role string, b bulkBody) (qbank2.BulkResult, error) {
		return h.svc.BulkArchive(c.Request.Context(), u, role, b.Items, b.Reason, b.Note)
	})
}

func (h *QBank2Handler) BulkRestore(c *gin.Context) {
	h.bulk(c, func(c *gin.Context, u uuid.UUID, role string, b bulkBody) (qbank2.BulkResult, error) {
		return h.svc.BulkRestore(c.Request.Context(), u, role, b.Items)
	})
}

func (h *QBank2Handler) BulkEdit(c *gin.Context) {
	h.bulk(c, func(c *gin.Context, u uuid.UUID, role string, b bulkBody) (qbank2.BulkResult, error) {
		in := qbank2.BulkEditInput{Items: b.Items, AddLabels: b.AddLabels, RemoveLabels: b.RemoveLabels}
		if b.Difficulty != nil {
			in.SetDifficulty = true
			if json.Unmarshal(b.Difficulty, &in.Difficulty) != nil {
				return qbank2.BulkResult{}, apperror.New(apperror.CodeValidation, "invalid difficulty")
			}
		}
		if b.QuestionType != nil {
			in.SetQuestionType = true
			if json.Unmarshal(b.QuestionType, &in.QuestionType) != nil {
				return qbank2.BulkResult{}, apperror.New(apperror.CodeValidation, "invalid question_type")
			}
		}
		if b.StatusKey != nil {
			in.SetStatus = true
			if json.Unmarshal(b.StatusKey, &in.StatusKey) != nil {
				return qbank2.BulkResult{}, apperror.New(apperror.CodeValidation, "invalid status_key")
			}
		}
		if b.LevelID != nil {
			in.SetLevel = true
			if json.Unmarshal(b.LevelID, &in.LevelID) != nil {
				return qbank2.BulkResult{}, apperror.New(apperror.CodeValidation, "invalid level_id")
			}
		}
		return h.svc.BulkEdit(c.Request.Context(), u, role, in)
	})
}

// ---- entitlements ----

func (h *QBank2Handler) MyEntitlements(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	items, err := h.svc.MyEntitlements(c.Request.Context(), userID, role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"entitlements": items})
}

func (h *QBank2Handler) AdminDefinitions(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	items, err := h.svc.AdminDefinitions(c.Request.Context(), role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"definitions": items})
}

type valueBody struct {
	Value     any        `json:"value"`
	Reason    string     `json:"reason"`
	ExpiresAt *time.Time `json:"expires_at"`
}

func (h *QBank2Handler) AdminSetDefault(c *gin.Context) {
	adminID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var b valueBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	if err := h.svc.AdminSetDefault(c.Request.Context(), adminID, role, c.Param("key"), b.Value); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *QBank2Handler) AdminPlans(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	m, err := h.svc.AdminPlans(c.Request.Context(), role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"plans": m})
}

func (h *QBank2Handler) AdminSetPlan(c *gin.Context) {
	adminID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var b valueBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	if err := h.svc.AdminSetPlan(c.Request.Context(), adminID, role, c.Param("tier"), c.Param("key"), b.Value); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *QBank2Handler) AdminAccount(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	res, err := h.svc.AdminAccount(c.Request.Context(), role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, res)
}

func (h *QBank2Handler) AdminSetOverride(c *gin.Context) {
	adminID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	var b valueBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	if err := h.svc.AdminSetOverride(c.Request.Context(), adminID, role, id, c.Param("key"), b.Value, b.Reason, b.ExpiresAt); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *QBank2Handler) AdminClearOverride(c *gin.Context) {
	adminID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	reason := c.Query("reason")
	if reason == "" {
		reason = "override removed"
	}
	if err := h.svc.AdminSetOverride(c.Request.Context(), adminID, role, id, c.Param("key"), nil, reason, nil); err != nil {
		response.Error(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// Performance returns interview statistics for one bank question (read-only aggregates, owner only).
func (h *QBank2Handler) Performance(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	p, err := h.svc.Performance(c.Request.Context(), userID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, p)
}

func (h *QBank2Handler) deleteField(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	cleared, err := h.svc.DeleteFieldDefinition(c.Request.Context(), userID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"questions_cleared": cleared})
}

func (h *QBank2Handler) DeleteFieldDef(c *gin.Context)      { h.deleteField(c) }
func (h *QBank2Handler) AdminDeleteFieldDef(c *gin.Context) { h.deleteField(c) }

// ---- configurable option lists and preferences ----

// OptionBody is the body of "add a value to a list".
type OptionBody struct {
	Name        string  `json:"name"`
	Color       string  `json:"color"`
	Description *string `json:"description"`
}

// OptionPatchBody edits a value; description null clears it, an absent field is left unchanged.
type OptionPatchBody struct {
	Name        *string         `json:"name"`
	Color       *string         `json:"color"`
	Description json.RawMessage `json:"description" swaggertype:"string"`
	Hidden      *bool           `json:"hidden"`
}

// OptionOrderBody is the new order of one list.
type OptionOrderBody struct {
	Keys []string `json:"keys"`
}

func (h *QBank2Handler) ListOptions(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	sets, err := h.svc.ListOptionSets(c.Request.Context(), userID, role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"options": sets})
}

func (h *QBank2Handler) CreateOption(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var b OptionBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	o, err := h.svc.CreateOption(c.Request.Context(), userID, role, c.Param("kind"), qbank2.OptionInput{Name: b.Name, Color: b.Color, Description: b.Description})
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, o)
}

func (h *QBank2Handler) UpdateOption(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var b OptionPatchBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	in := qbank2.OptionPatch{Name: b.Name, Color: b.Color, Hidden: b.Hidden}
	if b.Description != nil {
		in.SetDescription = true
		if json.Unmarshal(b.Description, &in.Description) != nil {
			qb2Bad(c, "invalid description")
			return
		}
	}
	o, err := h.svc.UpdateOption(c.Request.Context(), userID, role, c.Param("kind"), c.Param("key"), in)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, o)
}

func (h *QBank2Handler) ResetOption(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	o, err := h.svc.ResetOption(c.Request.Context(), userID, role, c.Param("kind"), c.Param("key"))
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, o)
}

func (h *QBank2Handler) ReorderOptions(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var b OptionOrderBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	list, err := h.svc.ReorderOptions(c.Request.Context(), userID, role, c.Param("kind"), b.Keys)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"options": list})
}

// DeleteOption removes a custom value; ?replace_with=<key> moves its questions to another value first.
func (h *QBank2Handler) DeleteOption(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var repl *string
	if v := c.Query("replace_with"); v != "" {
		repl = &v
	}
	moved, err := h.svc.DeleteOption(c.Request.Context(), userID, role, c.Param("kind"), c.Param("key"), repl)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"questions_updated": moved})
}

func (h *QBank2Handler) GetPreferences(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	p, err := h.svc.Preferences(c.Request.Context(), userID, role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, p)
}

func (h *QBank2Handler) SetPreferences(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var p qbank2.Prefs
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &p) {
		return
	}
	saved, err := h.svc.SetPreferences(c.Request.Context(), userID, role, p)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, saved)
}

func (h *QBank2Handler) deleteLabel(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	detached, err := h.svc.DeleteLabel(c.Request.Context(), userID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"questions_detached": detached})
}

func (h *QBank2Handler) DeleteLabel(c *gin.Context)      { h.deleteLabel(c) }
func (h *QBank2Handler) AdminDeleteLabel(c *gin.Context) { h.deleteLabel(c) }

type purchaseCapacityBody struct {
	Coins          int    `json:"coins"`
	IdempotencyKey string `json:"idempotency_key"`
}

// PurchaseCapacity buys more Question Bank capacity with interview coins (QuestionsPerCoin questions per coin).
func (h *QBank2Handler) PurchaseCapacity(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var b purchaseCapacityBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	r, err := h.svc.PurchaseCapacity(c.Request.Context(), userID, role, b.Coins, b.IdempotencyKey)
	if err != nil {
		response.Error(c, err)
		return
	}
	if r.Replayed {
		response.OK(c, r)
		return
	}
	response.Created(c, r)
}

type limitRequestBody struct {
	Key    string `json:"key"`
	Value  int    `json:"value"`
	Reason string `json:"reason"`
}

// RequestLimit files a request to raise a Question Bank limit.
func (h *QBank2Handler) RequestLimit(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	var b limitRequestBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	r, err := h.svc.RequestLimit(c.Request.Context(), userID, role, b.Key, b.Value, b.Reason)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.Created(c, r)
}

// MyLimitRequests lists the caller's requests.
func (h *QBank2Handler) MyLimitRequests(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	items, err := h.svc.MyLimitRequests(c.Request.Context(), userID, role)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"requests": items})
}

// CancelLimitRequest withdraws the caller's open request.
func (h *QBank2Handler) CancelLimitRequest(c *gin.Context) {
	userID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	r, err := h.svc.CancelLimitRequest(c.Request.Context(), userID, role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, r)
}

// AdminLimitRequests lists limit requests for the Admin.
func (h *QBank2Handler) AdminLimitRequests(c *gin.Context) {
	_, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	offset, _ := strconv.Atoi(c.Query("offset"))
	items, total, err := h.svc.AdminLimitRequests(c.Request.Context(), role, c.Query("status"), limit, offset)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, gin.H{"requests": items, "total": total})
}

type limitDecisionBody struct {
	Approve      bool   `json:"approve"`
	GrantedValue *int   `json:"granted_value"`
	Note         string `json:"note"`
}

// AdminDecideLimitRequest approves or rejects one request.
func (h *QBank2Handler) AdminDecideLimitRequest(c *gin.Context) {
	adminID, role, ok := reusableBankUser(c)
	if !ok {
		return
	}
	id, ok := qb2UUID(c, "id")
	if !ok {
		return
	}
	var b limitDecisionBody
	if !decodeStrictJSON(c, reusableBankSmallBodyLimit, &b) {
		return
	}
	r, err := h.svc.DecideLimitRequest(c.Request.Context(), adminID, role, id, b.Approve, b.GrantedValue, b.Note)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, r)
}
