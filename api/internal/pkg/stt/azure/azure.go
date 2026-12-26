// Package azure implements synchronous Azure Speech fast transcription without transcoding.
package azure

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/stt"
)

const (
	maxResponseBytes = 2 << 20

	defaultMaxRetries = 2
	defaultBackoff    = time.Second
	// maxRetryAfter caps how long a Retry-After header can make the Candidate wait.
	maxRetryAfter = 5 * time.Second
)

const APIVersion = "2024-11-15"
const Locale = "en-US"

var regionPattern = regexp.MustCompile(`^[a-z0-9]{1,40}$`)

// Config selects the Speech resource. Timeout is the budget for one Transcribe call including retries.
type Config struct {
	Key     string
	Region  string
	Timeout time.Duration
}

type Client struct {
	key        string
	endpoint   string
	region     string
	timeout    time.Duration
	maxRetries int
	backoff    time.Duration
	http       *http.Client
}

type Option func(*Client)

// WithEndpoint replaces the regional endpoint for HTTP tests.
func WithEndpoint(url string) Option { return func(c *Client) { c.endpoint = url } }

// WithRetries sets how many times a retryable failure is retried after the first attempt.
func WithRetries(n int) Option { return func(c *Client) { c.maxRetries = max(n, 0) } }

// WithBackoff sets the base delay before the first retry; it doubles on each further retry.
func WithBackoff(d time.Duration) Option { return func(c *Client) { c.backoff = max(d, 0) } }

func New(cfg Config, opts ...Option) (*Client, error) {
	if strings.TrimSpace(cfg.Key) == "" || strings.ContainsAny(cfg.Key, "\r\n") {
		return nil, errors.New("azure STT requires AZURE_SPEECH_KEY without newlines")
	}
	if !regionPattern.MatchString(cfg.Region) {
		return nil, errors.New("azure STT requires AZURE_SPEECH_REGION as a lowercase region name")
	}
	if cfg.Timeout <= 0 {
		return nil, errors.New("azure STT timeout must be positive")
	}
	c := &Client{key: cfg.Key, region: cfg.Region, endpoint: "https://" + cfg.Region + ".api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=" + APIVersion, timeout: cfg.Timeout, maxRetries: defaultMaxRetries, backoff: defaultBackoff, http: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	for _, opt := range opts {
		opt(c)
	}
	return c, nil
}

type classifiedError struct {
	err    error
	reason string
	// retryable marks a failure the same recording may get past; retryAfter is what the provider asked for.
	retryable  bool
	retryAfter time.Duration
}

func (e *classifiedError) Error() string     { return e.err.Error() + ": " + e.reason }
func (e *classifiedError) Unwrap() error     { return e.err }
func failure(err error, reason string) error { return &classifiedError{err: err, reason: reason} }
func retryable(reason string, after time.Duration) error {
	return &classifiedError{err: stt.ErrUnavailable, reason: reason, retryable: true, retryAfter: after}
}

// FailureReason returns a stable classification without provider response contents.
func FailureReason(err error) string {
	var classified *classifiedError
	switch {
	case err == nil:
		return ""
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.Is(err, context.Canceled):
		return "canceled"
	case errors.As(err, &classified):
		return classified.reason
	default:
		return "other"
	}
}

// Transcribe sends the recording inside the caller's deadline and the configured budget. It is sent again after
// a 429, a 5xx or a lost connection: Azure answers 429 below its limits while it scales up and asks clients to
// retry, and waiting a few seconds costs a Candidate less than speaking the whole answer again.
func (c *Client) Transcribe(ctx context.Context, audio stt.Audio) (result stt.Transcript, err error) {
	done := logger.Start(ctx, "stt.transcribe", logger.String("provider", "azure"), logger.Int("audio_bytes", len(audio.Data)))
	defer func() {
		done(err, logger.Duration("audio_duration", result.Duration), logger.String("reason", FailureReason(err)))
	}()
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	if err = ctx.Err(); err != nil {
		return result, err
	}
	if len(audio.Data) == 0 {
		return result, failure(stt.ErrNoSpeech, "no_speech")
	}
	switch audio.MimeType {
	case "audio/webm", "audio/ogg", "audio/wav", "audio/mp4", "audio/mpeg":
	default:
		return result, failure(stt.ErrUnsupportedAudio, "unsupported_audio")
	}
	body, contentType, err := requestBody(audio)
	if err != nil {
		return result, failure(stt.ErrUnavailable, "build_request")
	}
	for attempt := 0; ; attempt++ {
		result, err = c.attempt(ctx, body, contentType)
		var failed *classifiedError
		if !errors.As(err, &failed) || !failed.retryable || attempt >= c.maxRetries {
			return result, err
		}
		// Not enough time left to wait: the Candidate hears about the failure now instead of later.
		delay := min(max(c.backoff<<attempt, failed.retryAfter), maxRetryAfter)
		if deadline, ok := ctx.Deadline(); ok && time.Until(deadline) <= delay {
			return result, err
		}
		select {
		case <-ctx.Done():
			return result, ctx.Err()
		case <-time.After(delay):
		}
	}
}

// requestBody builds the multipart form once; every attempt sends the same bytes.
func requestBody(audio stt.Audio) ([]byte, string, error) {
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	header := make(textproto.MIMEHeader)
	header.Set("Content-Disposition", `form-data; name="audio"; filename="answer"`)
	header.Set("Content-Type", audio.MimeType)
	part, err := form.CreatePart(header)
	if err != nil {
		return nil, "", err
	}
	if _, err = part.Write(audio.Data); err != nil {
		return nil, "", err
	}
	if err = form.WriteField("definition", `{"locales":["`+Locale+`"]}`); err != nil {
		return nil, "", err
	}
	if err = form.Close(); err != nil {
		return nil, "", err
	}
	return body.Bytes(), form.FormDataContentType(), nil
}

// attempt sends the recording once.
func (c *Client) attempt(ctx context.Context, body []byte, contentType string) (result stt.Transcript, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.endpoint, bytes.NewReader(body))
	if err != nil {
		return result, failure(stt.ErrUnavailable, "build_request")
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Ocp-Apim-Subscription-Key", c.key)
	// Recorded in the usage ledger (KAN-396). Azure bills the audio it processed, which a 200 reply states even
	// when nothing was heard.
	call := aiusage.Start(ctx, "azure_speech", "fast-transcription", c.region)
	status, billed := 0, time.Duration(-1)
	defer func() {
		usage := aiusage.Result{Err: err, HTTPStatus: status, Reason: FailureReason(err)}
		if billed >= 0 {
			usage.Quantities = []aiusage.Quantity{aiusage.Duration(aiusage.AudioSeconds, billed)}
		}
		call.Finish(ctx, usage)
	}()
	resp, err := c.http.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return result, ctx.Err()
		}
		return result, retryable("unreachable", 0)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		status = resp.StatusCode
	}
	// Never expose provider error bodies: they can echo sensitive evidence or credentials.
	switch {
	case resp.StatusCode == 400 || resp.StatusCode == 415:
		return result, failure(stt.ErrUnsupportedAudio, "unsupported_audio")
	case resp.StatusCode == 401 || resp.StatusCode == 403:
		return result, failure(stt.ErrUnavailable, "auth_rejected")
	case resp.StatusCode == 429:
		return result, retryable("rate_limited", retryAfter(resp.Header.Get("Retry-After")))
	case resp.StatusCode == 408 || resp.StatusCode == 504:
		return result, failure(stt.ErrUnavailable, "timeout")
	case resp.StatusCode >= 500:
		return result, retryable("http_5xx", 0)
	case resp.StatusCode != 200:
		return result, failure(stt.ErrUnavailable, "http_error")
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
	if err != nil {
		if ctx.Err() != nil {
			return result, ctx.Err()
		}
		return result, failure(stt.ErrUnavailable, "read_error")
	}
	var decoded struct {
		DurationMilliseconds *int64 `json:"durationMilliseconds"`
		CombinedPhrases      []struct {
			Text string `json:"text"`
		} `json:"combinedPhrases"`
		Phrases json.RawMessage `json:"phrases"`
	}
	if len(data) > maxResponseBytes || json.Unmarshal(data, &decoded) != nil || decoded.DurationMilliseconds == nil || *decoded.DurationMilliseconds < 0 || *decoded.DurationMilliseconds > int64((1<<63-1)/time.Millisecond) {
		return result, failure(stt.ErrUnavailable, "invalid_response")
	}
	result.Duration = time.Duration(*decoded.DurationMilliseconds) * time.Millisecond
	billed = result.Duration
	var phrases []string
	for _, phrase := range decoded.CombinedPhrases {
		if text := strings.TrimSpace(phrase.Text); text != "" {
			phrases = append(phrases, text)
		}
	}
	result.Text = strings.Join(phrases, " ")
	if result.Text == "" {
		return result, failure(stt.ErrNoSpeech, "no_speech")
	}
	result.Confidence = phraseConfidence(decoded.Phrases)
	return result, nil
}

// retryAfter reads the header in seconds; anything else counts as absent.
func retryAfter(header string) time.Duration {
	seconds, err := strconv.Atoi(strings.TrimSpace(header))
	if err != nil || seconds <= 0 {
		return 0
	}
	return time.Duration(seconds) * time.Second
}

// phraseConfidence treats the optional score independently of the recognized text.
func phraseConfidence(raw json.RawMessage) *float64 {
	var phrases []struct {
		Text       string          `json:"text"`
		Confidence json.RawMessage `json:"confidence"`
		Duration   json.RawMessage `json:"durationMilliseconds"`
	}
	if json.Unmarshal(raw, &phrases) != nil {
		return nil
	}
	var mean, total float64
	for _, phrase := range phrases {
		if strings.TrimSpace(phrase.Text) == "" {
			continue
		}
		var score *float64
		var duration int64
		if json.Unmarshal(phrase.Confidence, &score) != nil || score == nil || *score < 0 || *score > 1 ||
			json.Unmarshal(phrase.Duration, &duration) != nil || duration <= 0 {
			return nil
		}
		total += float64(duration)
		mean += (*score - mean) * (float64(duration) / total)
	}
	if total == 0 {
		return nil
	}
	return &mean
}
