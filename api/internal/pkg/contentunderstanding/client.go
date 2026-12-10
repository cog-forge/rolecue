// Package contentunderstanding is the client of an Azure Content Understanding video analyzer. An analysis is
// asynchronous: Start sends a link to the recording and returns the operation to poll, Poll reads it until it
// has succeeded or failed. The API key and the links are secrets: neither is ever logged or put in an error.
package contentunderstanding

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"math"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

const (
	// maxResponseBytes bounds what is read from the provider: a long recording lists a few hundred events at most.
	maxResponseBytes = 8 << 20
	// operationPath is where the provider keeps an analysis result; Start never returns anything else.
	operationPath = "/contentunderstanding/analyzerResults/"
	keyHeader     = "Ocp-Apim-Subscription-Key"
)

// Config is the provider connection. Every field is required.
type Config struct {
	// Endpoint is the resource URL, for example https://name.services.ai.azure.com.
	Endpoint string
	// APIKey is the resource key. It is sent only to Endpoint.
	APIKey string
	// AnalyzerID is the analyzer built for the recordings, for example rolecue_video_analysis_v1.
	AnalyzerID string
	// APIVersion is the REST API version, for example 2025-11-01.
	APIVersion string
	// Timeout bounds one HTTP request, not the analysis, which takes minutes.
	Timeout time.Duration
}

// Client talks to one analyzer.
type Client struct {
	endpoint   *url.URL
	key        string
	analyzerID string
	apiVersion string
	http       *http.Client
}

// ErrTransient marks a failure worth trying again later: the provider or the network is busy or down.
var ErrTransient = errors.New("content understanding: transient failure")

// Error is a failed call. Code is the provider's short error code, when it sent one; the message is never kept
// because it may repeat the link or the file name.
type Error struct {
	Op        string
	Status    int
	Code      string
	transient bool
}

func (e *Error) Error() string {
	text := fmt.Sprintf("content understanding %s failed with status %d", e.Op, e.Status)
	if e.Code != "" {
		text += " (" + e.Code + ")"
	}
	return text
}

// Is lets errors.Is(err, ErrTransient) tell a retryable failure from a final one.
func (e *Error) Is(target error) bool { return target == ErrTransient && e.transient }

// New builds the client, or says what is missing.
func New(cfg Config) (*Client, error) {
	endpoint, err := url.Parse(strings.TrimSpace(cfg.Endpoint))
	if err != nil || endpoint.Scheme != "https" || endpoint.Host == "" {
		return nil, fmt.Errorf("content understanding endpoint must be an https URL")
	}
	if strings.TrimSpace(cfg.APIKey) == "" || strings.TrimSpace(cfg.AnalyzerID) == "" || strings.TrimSpace(cfg.APIVersion) == "" {
		return nil, fmt.Errorf("content understanding needs an API key, an analyzer ID and an API version")
	}
	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	return &Client{
		endpoint:   &url.URL{Scheme: "https", Host: endpoint.Host},
		key:        strings.TrimSpace(cfg.APIKey),
		analyzerID: strings.TrimSpace(cfg.AnalyzerID),
		apiVersion: strings.TrimSpace(cfg.APIVersion),
		// Redirects are never followed: the key must not leave the endpoint.
		http: &http.Client{Timeout: timeout, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}, nil
}

// Start asks the analyzer to analyse the video at sourceURL (a link the provider can fetch, such as a
// presigned read link) and returns the operation to poll.
func (c *Client) Start(ctx context.Context, sourceURL string) (string, error) {
	if u, err := url.Parse(sourceURL); err != nil || u.Scheme != "https" || u.Host == "" {
		return "", fmt.Errorf("content understanding source must be an https link")
	}
	body, err := json.Marshal(map[string]any{"inputs": []map[string]string{{"url": sourceURL}}})
	if err != nil {
		return "", err
	}
	endpoint := fmt.Sprintf("%s/contentunderstanding/analyzers/%s:analyze?api-version=%s",
		c.endpoint.String(), url.PathEscape(c.analyzerID), url.QueryEscape(c.apiVersion))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set(keyHeader, c.key)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return "", &Error{Op: "start", transient: true}
	}
	defer func() { _ = resp.Body.Close() }()
	payload, _ := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	if resp.StatusCode != http.StatusAccepted {
		return "", failure("start", resp.StatusCode, payload)
	}
	operation := resp.Header.Get("Operation-Location")
	if err := c.checkOperation(operation); err != nil {
		return "", err
	}
	return operation, nil
}

// checkOperation accepts only a result address under the configured endpoint, so a stored or forged value
// can never make the client send the key somewhere else.
func (c *Client) checkOperation(operation string) error {
	u, err := url.Parse(operation)
	if err != nil || u.Scheme != "https" || u.Host != c.endpoint.Host || !strings.HasPrefix(u.Path, operationPath) {
		return fmt.Errorf("content understanding returned an operation that is not under the endpoint")
	}
	return nil
}

// State is where the provider is with an analysis.
type State int

const (
	Running State = iota
	Succeeded
	Failed
)

// Outcome is one reading of an analysis. Result is set only when State is Succeeded; Code only when Failed.
type Outcome struct {
	State  State
	Code   string
	Result Result
}

// Result is what the analyzer found: a summary and the events in the order the provider listed them.
type Result struct {
	Summary string
	Events  []Event
	Usage   Usage
}

// Event is one observation. The times are milliseconds from the start of the video, nil when the model
// could not tell. Every text is model output and must be treated as untrusted.
type Event struct {
	Type        string
	StartMs     *float64
	EndMs       *float64
	Description string
	Evidence    string
}

// Usage is what the provider billed for the analysis.
type Usage struct {
	VideoHours             float64
	ContextualizationToken int64
	InputTokens            int64
	OutputTokens           int64
	// Models splits the tokens by the model deployment that billed them, in name order.
	Models []ModelTokens
}

// ModelTokens is what one model deployment billed inside an analysis.
type ModelTokens struct {
	Model  string
	Input  int64
	Output int64
}

// Poll reads an analysis started by Start.
func (c *Client) Poll(ctx context.Context, operation string) (Outcome, error) {
	if err := c.checkOperation(operation); err != nil {
		return Outcome{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, operation, nil)
	if err != nil {
		return Outcome{}, err
	}
	req.Header.Set(keyHeader, c.key)
	resp, err := c.http.Do(req)
	if err != nil {
		return Outcome{}, &Error{Op: "poll", transient: true}
	}
	defer func() { _ = resp.Body.Close() }()
	payload, _ := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	if resp.StatusCode != http.StatusOK {
		return Outcome{}, failure("poll", resp.StatusCode, payload)
	}
	return decode(payload)
}

// failure builds the error of a non-success status. 408, 429 and 5xx are transient; the rest are final.
func failure(op string, status int, body []byte) error {
	var envelope struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	_ = json.Unmarshal(body, &envelope)
	code := envelope.Error.Code
	if len(code) > 64 {
		code = code[:64]
	}
	transient := status == http.StatusRequestTimeout || status == http.StatusTooManyRequests || status >= 500
	return &Error{Op: op, Status: status, Code: code, transient: transient}
}

type valueString struct {
	Value string `json:"valueString"`
}

type valueNumber struct {
	Value *float64 `json:"valueNumber"`
}

type wireEvent struct {
	Object struct {
		Type        valueString `json:"EventType"`
		Start       valueNumber `json:"StartTimeMs"`
		End         valueNumber `json:"EndTimeMs"`
		Description valueString `json:"Description"`
		Evidence    valueString `json:"Evidence"`
	} `json:"valueObject"`
}

type wireResponse struct {
	Status string `json:"status"`
	Error  struct {
		Code string `json:"code"`
	} `json:"error"`
	Result struct {
		Contents []struct {
			Fields struct {
				Summary valueString `json:"Summary"`
				Events  struct {
					Array []wireEvent `json:"valueArray"`
				} `json:"Events"`
			} `json:"fields"`
		} `json:"contents"`
	} `json:"result"`
	Usage struct {
		VideoHours float64          `json:"videoHours"`
		Context    int64            `json:"contextualizationTokens"`
		Tokens     map[string]int64 `json:"tokens"`
	} `json:"usage"`
}

func decode(payload []byte) (Outcome, error) {
	var wire wireResponse
	if err := json.Unmarshal(payload, &wire); err != nil {
		return Outcome{}, fmt.Errorf("content understanding sent a reply that is not JSON")
	}
	switch strings.ToLower(wire.Status) {
	case "notstarted", "running":
		return Outcome{State: Running}, nil
	case "failed", "canceled":
		code := wire.Error.Code
		if len(code) > 64 {
			code = code[:64]
		}
		return Outcome{State: Failed, Code: code}, nil
	case "succeeded":
	default:
		return Outcome{}, fmt.Errorf("content understanding sent an unknown status")
	}
	if len(wire.Result.Contents) == 0 {
		return Outcome{}, fmt.Errorf("content understanding finished without any content")
	}
	fields := wire.Result.Contents[0].Fields
	result := Result{Summary: fields.Summary.Value, Usage: wire.usage()}
	for _, e := range fields.Events.Array {
		o := e.Object
		result.Events = append(result.Events, Event{
			Type: o.Type.Value, StartMs: finite(o.Start.Value), EndMs: finite(o.End.Value),
			Description: o.Description.Value, Evidence: o.Evidence.Value,
		})
	}
	return Outcome{State: Succeeded, Result: result}, nil
}

// usage adds up the model tokens: the provider names them per model, for example gpt-5.4-input.
func (w wireResponse) usage() Usage {
	u := Usage{VideoHours: w.Usage.VideoHours, ContextualizationToken: w.Usage.Context}
	models := map[string]*ModelTokens{}
	for _, name := range slices.Sorted(maps.Keys(w.Usage.Tokens)) {
		count := w.Usage.Tokens[name]
		model, isInput := strings.CutSuffix(name, "-input")
		if !isInput {
			var isOutput bool
			if model, isOutput = strings.CutSuffix(name, "-output"); !isOutput {
				continue
			}
		}
		m := models[model]
		if m == nil {
			m = &ModelTokens{Model: model}
			models[model] = m
		}
		if isInput {
			m.Input += count
			u.InputTokens += count
		} else {
			m.Output += count
			u.OutputTokens += count
		}
	}
	for _, model := range slices.Sorted(maps.Keys(models)) {
		u.Models = append(u.Models, *models[model])
	}
	return u
}

func finite(v *float64) *float64 {
	if v == nil || math.IsNaN(*v) || math.IsInf(*v, 0) {
		return nil
	}
	return v
}
