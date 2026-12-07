package contentunderstanding

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

const succeededBody = `{
  "id": "op1", "status": "Succeeded",
  "result": {"contents": [{"fields": {
    "Summary": {"type": "string", "valueString": "A person sits at a desk."},
    "Events": {"type": "array", "valueArray": [
      {"type": "object", "valueObject": {
        "EventType": {"valueString": "PHONE_USAGE"}, "StartTimeMs": {"valueNumber": 14250}, "EndTimeMs": {"valueNumber": 19950},
        "Description": {"valueString": "Looks at a phone."}, "Evidence": {"valueString": "A phone is visible."}}},
      {"type": "object", "valueObject": {
        "EventType": {"valueString": "LOOKING_AWAY"}, "Description": {"valueString": "Looks aside."}, "Evidence": {"valueString": "Head turned."}}}
    ]}}}]},
  "usage": {"videoHours": 0.053, "contextualizationTokens": 52500, "tokens": {"gpt-5.4-input": 27870, "gpt-5.4-output": 1594}}
}`

// newTestClient points a client at a TLS test server, the only way to reach it over https.
func newTestClient(t *testing.T, handler http.HandlerFunc) (*Client, *httptest.Server) {
	t.Helper()
	server := httptest.NewTLSServer(handler)
	t.Cleanup(server.Close)
	client, err := New(Config{Endpoint: server.URL, APIKey: "secret-key", AnalyzerID: "analyzer_v1", APIVersion: "2025-11-01"})
	if err != nil {
		t.Fatal(err)
	}
	client.http = server.Client()
	client.http.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return client, server
}

func TestNewRejectsIncompleteConfig(t *testing.T) {
	for name, cfg := range map[string]Config{
		"plain http":  {Endpoint: "http://x.example", APIKey: "k", AnalyzerID: "a", APIVersion: "v"},
		"no host":     {Endpoint: "https://", APIKey: "k", AnalyzerID: "a", APIVersion: "v"},
		"no key":      {Endpoint: "https://x.example", AnalyzerID: "a", APIVersion: "v"},
		"no analyzer": {Endpoint: "https://x.example", APIKey: "k", APIVersion: "v"},
		"no version":  {Endpoint: "https://x.example", APIKey: "k", AnalyzerID: "a"},
	} {
		if _, err := New(cfg); err == nil {
			t.Errorf("%s: want an error", name)
		}
	}
}

func TestStartSendsTheLinkAndReturnsTheOperation(t *testing.T) {
	var path, key, body string
	client, server := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		path, key = r.URL.RequestURI(), r.Header.Get(keyHeader)
		raw, _ := io.ReadAll(r.Body)
		body = string(raw)
		w.Header().Set("Operation-Location", "https://"+r.Host+operationPath+"op1?api-version=2025-11-01")
		w.WriteHeader(http.StatusAccepted)
	})
	operation, err := client.Start(context.Background(), "https://bucket.example/video?sig=abc")
	if err != nil {
		t.Fatal(err)
	}
	if want := "/contentunderstanding/analyzers/analyzer_v1:analyze?api-version=2025-11-01"; path != want {
		t.Errorf("path = %q, want %q", path, want)
	}
	if key != "secret-key" {
		t.Errorf("key header = %q", key)
	}
	if !strings.Contains(body, `"url":"https://bucket.example/video?sig=abc"`) {
		t.Errorf("body = %s", body)
	}
	if !strings.HasPrefix(operation, server.URL+operationPath) {
		t.Errorf("operation = %q", operation)
	}
}

func TestStartRefusesANonHTTPSLink(t *testing.T) {
	client, _ := newTestClient(t, func(http.ResponseWriter, *http.Request) { t.Error("must not call the provider") })
	for _, link := range []string{"http://bucket.example/video", "file:///etc/passwd", "", "not a url"} {
		if _, err := client.Start(context.Background(), link); err == nil {
			t.Errorf("link %q: want an error", link)
		}
	}
}

func TestStartRefusesAnOperationOutsideTheEndpoint(t *testing.T) {
	client, _ := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Operation-Location", "https://evil.example"+operationPath+"op1")
		w.WriteHeader(http.StatusAccepted)
	})
	if _, err := client.Start(context.Background(), "https://bucket.example/video"); err == nil {
		t.Fatal("want an error for a foreign operation")
	}
}

func TestStartClassifiesFailures(t *testing.T) {
	for status, transient := range map[int]bool{
		http.StatusBadRequest: false, http.StatusUnauthorized: false, http.StatusNotFound: false,
		http.StatusRequestTimeout: true, http.StatusTooManyRequests: true, http.StatusBadGateway: true, http.StatusServiceUnavailable: true,
	} {
		client, _ := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(status)
			_, _ = w.Write([]byte(`{"error":{"code":"InvalidContent","message":"https://secret.example/x?sig=1"}}`))
		})
		_, err := client.Start(context.Background(), "https://bucket.example/video")
		if err == nil || errors.Is(err, ErrTransient) != transient {
			t.Errorf("status %d: err = %v, transient want %v", status, err, transient)
		}
		if err != nil && strings.Contains(err.Error(), "secret.example") {
			t.Errorf("status %d: error repeats the provider message: %v", status, err)
		}
	}
}

func TestStartNetworkFailureIsTransient(t *testing.T) {
	client, server := newTestClient(t, func(http.ResponseWriter, *http.Request) {})
	server.Close()
	_, err := client.Start(context.Background(), "https://bucket.example/video")
	if !errors.Is(err, ErrTransient) {
		t.Fatalf("err = %v, want transient", err)
	}
}

func TestPollReadsEachState(t *testing.T) {
	bodies := map[string]string{
		"running":   `{"status":"Running"}`,
		"notstart":  `{"status":"NotStarted"}`,
		"failed":    `{"status":"Failed","error":{"code":"ContentFiltered","message":"x"}}`,
		"succeeded": succeededBody,
	}
	for name, body := range bodies {
		client, server := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get(keyHeader) != "secret-key" {
				t.Error("missing key")
			}
			_, _ = w.Write([]byte(body))
		})
		out, err := client.Poll(context.Background(), server.URL+operationPath+"op1?api-version=2025-11-01")
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		switch name {
		case "running", "notstart":
			if out.State != Running {
				t.Errorf("%s: state = %v", name, out.State)
			}
		case "failed":
			if out.State != Failed || out.Code != "ContentFiltered" {
				t.Errorf("failed: %+v", out)
			}
		case "succeeded":
			r := out.Result
			if out.State != Succeeded || r.Summary != "A person sits at a desk." || len(r.Events) != 2 {
				t.Fatalf("succeeded: %+v", out)
			}
			first, second := r.Events[0], r.Events[1]
			if first.Type != "PHONE_USAGE" || *first.StartMs != 14250 || *first.EndMs != 19950 {
				t.Errorf("first event: %+v", first)
			}
			if second.StartMs != nil || second.EndMs != nil {
				t.Errorf("second event times must be nil: %+v", second)
			}
			if r.Usage.InputTokens != 27870 || r.Usage.OutputTokens != 1594 || r.Usage.ContextualizationToken != 52500 || r.Usage.VideoHours != 0.053 {
				t.Errorf("usage: %+v", r.Usage)
			}
		}
	}
}

func TestPollSucceededWithoutEventsHasNone(t *testing.T) {
	client, server := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"status":"Succeeded","result":{"contents":[{"fields":{"Summary":{"valueString":"Nothing."},"Events":{"type":"array"}}}]}}`))
	})
	out, err := client.Poll(context.Background(), server.URL+operationPath+"op1")
	if err != nil || out.State != Succeeded || len(out.Result.Events) != 0 || out.Result.Summary != "Nothing." {
		t.Fatalf("out = %+v, err = %v", out, err)
	}
}

func TestPollRefusesAnOperationOutsideTheEndpointAndNeverSendsTheKey(t *testing.T) {
	client, _ := newTestClient(t, func(http.ResponseWriter, *http.Request) { t.Error("must not call the provider") })
	for _, operation := range []string{
		"https://evil.example" + operationPath + "op1",
		"http://" + hostOf(t, client) + operationPath + "op1",
		"https://" + hostOf(t, client) + "/other/op1",
		"",
	} {
		if _, err := client.Poll(context.Background(), operation); err == nil {
			t.Errorf("operation %q: want an error", operation)
		}
	}
}

func TestPollRejectsUnusableReplies(t *testing.T) {
	for name, body := range map[string]string{
		"not json":       `<html>`,
		"unknown status": `{"status":"Weird"}`,
		"no contents":    `{"status":"Succeeded","result":{"contents":[]}}`,
	} {
		client, server := newTestClient(t, func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(body)) })
		if _, err := client.Poll(context.Background(), server.URL+operationPath+"op1"); err == nil {
			t.Errorf("%s: want an error", name)
		}
	}
}

func TestRedirectsAreNotFollowed(t *testing.T) {
	client, server := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "https://evil.example/", http.StatusFound)
	})
	if _, err := client.Poll(context.Background(), server.URL+operationPath+"op1"); err == nil {
		t.Fatal("a redirect must be an error, not followed")
	}
}

func hostOf(t *testing.T, c *Client) string {
	t.Helper()
	u, err := url.Parse(c.endpoint.String())
	if err != nil {
		t.Fatal(err)
	}
	return u.Host
}
