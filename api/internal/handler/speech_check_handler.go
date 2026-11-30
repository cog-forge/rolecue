package handler

import (
	"context"
	"errors"
	"io"
	"net/http"

	"github.com/cog-forge/rolecue/api/internal/features/interview/runtime"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
)

// MaxSpeechCheckBytes is the largest recording the preflight speech check accepts. The page records about
// four seconds, which is a few tens of kilobytes; the cap only stops someone using the route as an upload.
const MaxSpeechCheckBytes = 512 << 10

// SpeechChecker runs one short recording through the live interview's speech-to-text engine.
type SpeechChecker interface {
	Check(ctx context.Context, mimeType string, data []byte) (runtime.SpeechResult, error)
}

// SpeechCheckHandler serves the preflight "speak and see it" check.
type SpeechCheckHandler struct{ checker SpeechChecker }

// NewSpeechCheckHandler returns a handler over checker.
func NewSpeechCheckHandler(checker SpeechChecker) *SpeechCheckHandler {
	return &SpeechCheckHandler{checker: checker}
}

// SpeechCheckResponse is the outcome of one speech check. Text is present only when Status is "ok".
type SpeechCheckResponse struct {
	Status string `json:"status" enums:"ok,no_speech,unavailable"`
	Text   string `json:"text,omitempty"`
}

// Check godoc
// @Summary Check speech recognition before an interview
// @Description Candidates only. The body is one short audio recording (about four seconds, at most 512 KiB) with a Content-Type of audio/webm, audio/ogg, audio/mp4 or audio/wav. It goes through the same speech-to-text engine as the live interview and the words heard come back, so the page can show that speaking works. Nothing is stored or logged, no session is needed and no coins are used. A silent recording or an unavailable speech service is a 200 with that status, so the page can offer a retry.
// @Tags interviews
// @Accept audio/webm,audio/ogg,audio/mp4,audio/wav
// @Produce json
// @Security SessionCookie
// @Param recording body string true "Audio recording" format(binary)
// @Success 200 {object} response.Envelope{data=SpeechCheckResponse}
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 429 {object} response.Envelope
// @Failure 500 {object} response.Envelope
// @Router /interviews/speech-check [post]
func (h *SpeechCheckHandler) Check(c *gin.Context) {
	user, ok := middleware.CurrentUser(c)
	if !ok {
		response.Error(c, apperror.New(apperror.CodeInvalidToken, "authentication required"))
		return
	}
	if user.Role != "candidate" {
		response.Error(c, apperror.New(apperror.CodeForbidden, "only a Candidate can check speech recognition"))
		return
	}
	mimeType := c.GetHeader("Content-Type")
	if mimeType == "" {
		response.Error(c, apperror.New(apperror.CodeValidation, "the recording needs a Content-Type"))
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, MaxSpeechCheckBytes))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			response.Error(c, apperror.New(apperror.CodeValidation, "the recording is too large"))
			return
		}
		response.Error(c, apperror.New(apperror.CodeValidation, "the recording could not be read"))
		return
	}
	if len(body) == 0 {
		response.Error(c, apperror.New(apperror.CodeValidation, "the recording is empty"))
		return
	}
	result, err := h.checker.Check(c.Request.Context(), mimeType, body)
	if errors.Is(err, runtime.ErrSpeechAudio) {
		response.Error(c, apperror.New(apperror.CodeValidation, "the recording could not be used; record it again"))
		return
	}
	if err != nil {
		response.Error(c, err)
		return
	}
	out := SpeechCheckResponse{Status: string(result.Status)}
	if result.Status == runtime.SpeechOK {
		out.Text = result.Text
	}
	response.OK(c, out)
}
