//go:build integration

package tests

import (
	"bufio"
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

type matrixRoles uint8

const (
	candidateRole matrixRoles = 1 << iota
	recruiterRole
	adminRole
	allRoles = candidateRole | recruiterRole | adminRole
)

var matrixRoleOrder = []struct {
	name string
	mask matrixRoles
}{{"candidate", candidateRole}, {"recruiter", recruiterRole}, {"admin", adminRole}}

type matrixPolicy struct {
	access         string
	roles          matrixRoles
	ownerScoped    bool
	fixture        string
	middlewareOnly bool
	ownerDenial    matrixExpectation
}

func (p matrixPolicy) allowed() matrixRoles {
	if p.roles != 0 {
		return p.roles
	}
	switch p.access {
	case "candidate":
		return candidateRole
	case "recruiter":
		return recruiterRole
	case "admin", "admin+mfa":
		return adminRole
	case "session", "onboarded-session":
		return allRoles
	default:
		return 0
	}
}

type matrixTarget struct {
	owner   string
	variant string
}

func (p matrixPolicy) ownerTargets() []matrixTarget {
	switch p.fixture {
	case "":
		return nil
	case "photo", "photo upload", "avatar", "unlisted avatar", "listing", "top-up order":
		return []matrixTarget{{owner: "candidate"}, {owner: "recruiter"}}
	case "interview report":
		return []matrixTarget{{owner: "candidate", variant: "practice"}, {owner: "candidate", variant: "recruitment"}, {owner: "recruiter", variant: "recruitment"}}
	case "practice or recruitment start":
		return []matrixTarget{{owner: "candidate", variant: "practice"}, {owner: "candidate", variant: "recruitment"}}
	case "posting PDF or avatar":
		return []matrixTarget{{owner: "recruiter", variant: "foreign PDF"}, {owner: "recruiter", variant: "foreign avatar"}}
	case "private rubric", "posting", "posting question", "recruitment dossier":
		return []matrixTarget{{owner: "recruiter"}}
	default:
		return []matrixTarget{{owner: "candidate"}}
	}
}

// httptest does not use a listener. Business handlers can extend the response deadline or
// detect an upgrade request, but none of the refused probes may actually upgrade a connection.
type matrixRecorder struct {
	*httptest.ResponseRecorder
	upgradeAttempted bool
}

func (*matrixRecorder) SetWriteDeadline(time.Time) error { return nil }

func (r *matrixRecorder) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	r.upgradeAttempted = true
	return nil, nil, errors.New("matrix recorder has no network connection")
}

type matrixResponse struct {
	status           int
	code             string
	hasData          bool
	upgradeAttempted bool
}

func matrixRequest(t *testing.T, engine *gin.Engine, f matrixFixtures, route string, policy matrixPolicy,
	actor uuid.UUID, target matrixTarget, webhookSignature string) matrixResponse {
	t.Helper()
	method, path, _ := strings.Cut(route, " ")
	id := f.roleProfile
	switch policy.fixture {
	case "avatar":
		id = f.avatars[target.owner]
	case "listing":
		id = f.listings[target.owner]
	case "posting", "posting question", "recruitment dossier":
		id = f.posting
	case "application":
		id = f.application
	case "interview-eligible application":
		id = f.nextApplication
	case "practice session":
		id = f.practice
	case "recruitment session":
		id = f.recruitment
	case "active recruitment session":
		id = f.activeRecruitment
	case "interview report":
		id = f.practice
		if target.variant == "recruitment" {
			id = f.recruitment
		}
	case "private rubric":
		id = f.rubric
	case "role profile PDF":
		id = f.roleUpload
	}
	path = strings.NewReplacer(
		":id", id.String(), ":questionId", f.postingQuestion.String(),
		":applicationId", f.application.String(), ":item_id", f.roadmapItem.String(),
		":owner", f.actors[target.owner].String(), ":key", f.photos[target.owner].String(),
		"*any", "index.html",
	).Replace(path)
	data, contentType := matrixBody(t, f, route, target, webhookSignature)
	req := httptest.NewRequestWithContext(t.Context(), method, path, bytes.NewReader(data))
	req.Header.Set("Origin", matrixOrigin)
	req.Header.Set("Content-Type", contentType)
	if actor != uuid.Nil {
		req.AddCookie(&http.Cookie{Name: "nfr.session_token", Value: actor.String()})
	}
	if strings.HasSuffix(path, "/live") || strings.HasSuffix(path, "/listen") {
		req.Header.Set("Connection", "Upgrade")
		req.Header.Set("Upgrade", "websocket")
		req.Header.Set("Sec-WebSocket-Version", "13")
		req.Header.Set("Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ==")
	}
	rec := &matrixRecorder{ResponseRecorder: httptest.NewRecorder()}
	engine.ServeHTTP(rec, req)
	var body struct {
		Data  json.RawMessage `json:"data"`
		Error *struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	result := matrixResponse{
		status: rec.Code, hasData: len(body.Data) > 0 && string(body.Data) != "null", upgradeAttempted: rec.upgradeAttempted,
	}
	if body.Error != nil {
		result.code = body.Error.Code
	}
	return result
}

func matrixBody(t *testing.T, f matrixFixtures, route string, target matrixTarget, signature string) ([]byte, string) {
	t.Helper()
	var body string
	switch route {
	case "DELETE /inventory/avatars/:id", "GET /inventory/avatars/:id":
		return nil, ""
	case "PUT /marketplace/my-listings/:id/preview":
		// The handler checks the media type before the owner, so a probe needs a body it would accept.
		return []byte("RIFF\x1a\x00\x00\x00WEBPVP8 \x0e\x00\x00\x00" + strings.Repeat("\x00", 14)), "image/webp"
	case "POST /wallet/webhook/payos":
		body = fmt.Sprintf(`{"code":"00","desc":"success","success":true,"data":{"orderCode":%d},"signature":"%s"}`, f.orders["candidate"], signature)
	case "POST /onboarding/role":
		body = `{"role":"candidate"}`
	case "POST /role-profiles":
		body = fmt.Sprintf(`{"rawText":%q}`, matrixJD)
	case "POST /role-profiles/uploads":
		body = `{"fileName":"fixture.pdf","contentType":"application/pdf","sizeBytes":50}`
	case "POST /job-postings/document-uploads", "POST /job-board/:id/applications/cv-uploads", "POST /inventory/avatars/vrm-uploads":
		body = `{"content_type":"application/pdf","size_bytes":50}`
	case "PUT /role-profiles/:id":
		body = `{"title":"Matrix role","seniorityLevel":"junior","requirements":[{"name":"PostgreSQL","kind":"technology","target":"Write database tests","type":"required"}]}`
	case "PATCH /profile":
		body = fmt.Sprintf(`{"photo_upload_id":%q}`, f.photoUploads[target.owner].String())
	case "POST /interviews":
		body = fmt.Sprintf(`{"type":"practice","role_profile_id":%q}`, f.roleProfile.String())
		if target.variant == "recruitment" {
			body = fmt.Sprintf(`{"type":"recruitment","application_id":%q}`, f.nextApplication.String())
		}
	case "POST /interviews/:id/turns":
		body = `{"position":1,"answer":"Fixture response"}`
	case "POST /interviews/:id/recording":
		body = `{"content_type":"video/webm","size":4}`
	case "PUT /interview-setups/practice/:id", "PUT /interview-setups/recruitment/:id":
		body = `{"environment":"executive-3d"}`
	case "POST /wallet/deposit/sync":
		body = fmt.Sprintf(`{"order_code":%d}`, f.orders[target.owner])
	case "POST /wallet/deposit/checkout":
		body = fmt.Sprintf(`{"package_id":%q}`, f.coinPackage.String())
	case "POST /job-postings":
		upload, avatar := f.postingUploads["recruiter"], f.avatars["other-recruiter"]
		if target.variant == "foreign avatar" {
			upload, avatar = f.postingUploads["other-recruiter"], f.avatars["recruiter"]
		}
		body = fmt.Sprintf(`{"title":"Matrix position","document_id":%q,"seniority_level":"junior","required_avatar_id":%q,"required_voice_id":%q,"salary_min":1000,"salary_max":2000,"salary_currency":"USD","requirements":[{"name":"PostgreSQL","target":"database","type":"required"}]}`, upload.String(), avatar.String(), f.voice.String())
	case "POST /job-postings/extract":
		body = fmt.Sprintf(`{"raw_text":%q}`, matrixJD)
	case "POST /job-postings/documents":
		var buf bytes.Buffer
		writer := multipart.NewWriter(&buf)
		part, err := writer.CreateFormFile("file", "fixture.pdf")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = part.Write([]byte(matrixPDF)); err != nil {
			t.Fatal(err)
		}
		if err = writer.Close(); err != nil {
			t.Fatal(err)
		}
		return buf.Bytes(), writer.FormDataContentType()
	case "PATCH /job-postings/:id":
		body = `{"title":"Matrix edit"}`
	case "POST /job-postings/:id/question-impact":
		body = fmt.Sprintf(`{"title":"Matrix edit","seniority_level":"junior","requirements":[{"name":"PostgreSQL","target":"database","type":"required"}],"raw_text":%q}`, matrixJD)
	case "POST /job-postings/:id/questions", "PATCH /job-postings/:id/questions/:questionId":
		body = `{"content":"How do you review a database change?"}`
	case "POST /job-postings/:id/questions/import":
		body = fmt.Sprintf(`{"question_ids":[%q]}`, f.postingQuestion.String())
	case "POST /job-postings/:id/questions/apply-rubric":
		question := f.postingQuestion.String()
		body = fmt.Sprintf(`{"rubric_id":%q,"question_ids":[%q],"previous_revisions":{%q:%q}}`, f.rubric.String(), question, question, strings.Repeat("0", 64))
	case "PUT /job-postings/:id/evaluation-weights":
		body = fmt.Sprintf(`{"weights":[{"metric_id":%q,"percentage":100}]}`, f.metric.String())
	case "POST /job-postings/:id/applications/:applicationId/reject-cv":
		body = `{"reject_reason":"Fixture reason"}`
	case "POST /job-postings/:id/applications/:applicationId/decision":
		body = `{"decision":"approve"}`
	case "POST /job-postings/:id/interview-capacity":
		body = `{"slots":1}`
	case "POST /marketplace/my-listings":
		body = fmt.Sprintf(`{"avatar_id":%q,"title":"Matrix avatar","default_personality":"calm","price_coins":5,"rights_note":"Original test avatar"}`, f.unlistedAvatars[target.owner].String())
	case "PUT /marketplace/my-listings/:id":
		body = `{"expected_updated_at":"2026-01-01T00:00:00Z","title":"Matrix edit","default_personality":"calm","price_coins":5,"rights_note":"Original test avatar"}`
	case "POST /marketplace/my-listings/:id/submit":
		body = `{"expected_updated_at":"2026-01-01T00:00:00Z","image_sharing_consent":true}`
	case "POST /marketplace/my-listings/:id/delist":
		body = `{"expected_updated_at":"2026-01-01T00:00:00Z"}`
	case "PATCH /rubrics/:id":
		body = `{"updated_at":"2026-01-01T00:00:00Z","name":"Matrix updated rubric"}`
	default:
		body = "{}"
	}
	return []byte(body), "application/json"
}

type matrixExpectation struct {
	status int
	code   string
	reason string
}

type matrixProbe struct {
	label     string
	actor     uuid.UUID
	target    matrixTarget
	want      matrixExpectation
	signature string
}

func matrixClientError(status int) bool {
	return status >= http.StatusBadRequest && status < http.StatusInternalServerError
}

func matrixProbes(f matrixFixtures, policy matrixPolicy) []matrixProbe {
	targets := policy.ownerTargets()
	target := matrixTarget{owner: "candidate"}
	if len(targets) > 0 {
		target = targets[0]
	}
	if policy.access == "public" {
		return []matrixProbe{{label: "anonymous", target: target, want: matrixExpectation{status: http.StatusOK}}}
	}
	if policy.access == "webhook" {
		mac := hmac.New(sha256.New, []byte(matrixChecksum))
		_, _ = fmt.Fprintf(mac, "orderCode=%d", f.orders["candidate"])
		return []matrixProbe{
			{label: "signed webhook without session", target: target, want: matrixExpectation{status: http.StatusOK}, signature: hex.EncodeToString(mac.Sum(nil))},
			{label: "bad webhook signature", target: target, want: matrixPayOSBadSignature, signature: strings.Repeat("0", 64)},
		}
	}
	probes := []matrixProbe{{label: "no session", target: target, want: matrixExpectation{http.StatusUnauthorized, "INVALID_TOKEN", "Session or service credential is absent."}}}
	if policy.access == "internal/service" {
		return probes
	}
	// Isolate account state by using a role that would otherwise be allowed on this route.
	for _, role := range matrixRoleOrder {
		if policy.allowed()&role.mask != 0 {
			want := matrixExpectation{status: http.StatusForbidden, code: "FORBIDDEN"}
			probes = append(probes,
				matrixProbe{label: "locked", actor: f.actors["locked-"+role.name], target: target, want: want},
				matrixProbe{label: "unverified", actor: f.actors["unverified-"+role.name], target: target, want: want})
			break
		}
	}
	for _, role := range matrixRoleOrder {
		if policy.allowed()&role.mask == 0 {
			want := matrixExpectation{status: http.StatusForbidden}
			probes = append(probes, matrixProbe{label: "wrong role " + role.name, actor: f.actors[role.name], target: target, want: want})
			if policy.fixture == "interview report" {
				probes = append(probes, matrixProbe{label: "wrong role " + role.name + " (recruitment)",
					actor: f.actors[role.name], target: matrixTarget{owner: "candidate", variant: "recruitment"}, want: want})
			}
		} else if policy.access != "session" && role.mask != adminRole {
			probes = append(probes, matrixProbe{label: "not onboarded " + role.name, actor: f.actors["pending-"+role.name],
				target: target, want: matrixExpectation{status: http.StatusForbidden, code: "FORBIDDEN"}})
		}
	}
	if policy.access == "admin+mfa" || policy.access == "admin" {
		probes = append(probes, matrixProbe{label: "admin without MFA", actor: f.actors["no-mfa"],
			target: target, want: matrixExpectation{status: http.StatusForbidden, code: "ADMIN_MFA_REQUIRED"}})
	}
	ownerDenial := policy.ownerDenial
	if ownerDenial.status == 0 {
		ownerDenial.status = http.StatusForbidden
	}
	for _, owner := range targets {
		label := "other " + owner.owner
		if owner.variant != "" {
			label += " (" + owner.variant + ")"
		}
		probes = append(probes, matrixProbe{label: label, actor: f.actors["other-"+owner.owner], target: owner, want: ownerDenial})
	}
	return probes
}

func matrixApplyDenialOverrides(t *testing.T, route string, probes []matrixProbe) {
	t.Helper()
	overrides := matrixDenialOverrides[route]
	matched := 0
	for i, probe := range probes {
		want, ok := overrides[probe.label]
		if !ok {
			continue
		}
		if !strings.HasPrefix(probe.label, "wrong role ") && !strings.HasPrefix(probe.label, "other ") {
			t.Fatalf("%s, %s: denial override requires a role or owner probe", route, probe.label)
		}
		probes[i].want = want
		matched++
	}
	if matched != len(overrides) {
		t.Fatalf("%s has %d denial overrides without a probe", route, len(overrides)-matched)
	}
}

func TestNFR4_RouteMatrix(t *testing.T) {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		t.Fatal("DATABASE_URL must point to a migrated test database")
	}
	pool, err := pgxpool.New(t.Context(), dsn)
	if err != nil {
		t.Fatal("invalid test database configuration")
	}
	t.Cleanup(pool.Close)
	fixtures := newMatrixFixtures(t, newSeed(t, t.Context(), pool))
	sessions := nfrSessions{}
	for _, actor := range fixtures.actors {
		sessions[actor.String()] = actor
	}
	priorMode := gin.Mode()
	gin.SetMode(gin.TestMode)
	t.Cleanup(func() { gin.SetMode(priorMode) })
	engine := matrixEngine(t, pool, sessions)
	var routes []string
	for _, entry := range engine.Routes() {
		routes = append(routes, entry.Method+" "+entry.Path)
	}
	slices.Sort(routes)
	for _, route := range routes {
		policy, ok := matrixPolicies[route]
		if !ok {
			t.Errorf("unclassified registered route %s", route)
			continue
		}
		if policy.ownerScoped != (len(policy.ownerTargets()) > 0) {
			t.Errorf("%s has inconsistent ownership classification", route)
		}
		if policy.ownerDenial.status != 0 && !policy.ownerScoped {
			t.Errorf("%s has an owner denial expectation but no owner probe", route)
		}
		switch policy.access {
		case "public", "session", "onboarded-session", "candidate", "recruiter", "admin", "admin+mfa", "internal/service", "webhook":
		default:
			t.Errorf("%s has unrecognized access class %s", route, policy.access)
		}
	}
	for route := range matrixPolicies {
		if _, ok := slices.BinarySearch(routes, route); !ok {
			t.Errorf("classification has no registered route %s", route)
		}
	}
	for route := range matrixDenialOverrides {
		if _, ok := matrixPolicies[route]; !ok {
			t.Errorf("denial override has no classified route %s", route)
		}
	}
	if t.Failed() {
		t.FailNow()
	}

	total, failures := 0, 0
	counts := map[string]int{}
	for _, route := range routes {
		counts[matrixPolicies[route].access]++
	}
	t.Logf("N-4 inventory: %d registered routes %v", len(routes), counts)
	for _, route := range routes {
		policy := matrixPolicies[route]
		probes := matrixProbes(fixtures, policy)
		matrixApplyDenialOverrides(t, route, probes)
		accessDenial := policy.access != "public" && policy.access != "webhook"
		results := make([]string, 0, len(probes))
		for _, probe := range probes {
			want := probe.want
			if accessDenial && (!matrixClientError(want.status) || (want.status != http.StatusForbidden && want.reason == "")) {
				t.Fatalf("%s, %s: access denial expectation needs a 4xx status and a reason for any status other than 403", route, probe.label)
			}
			got := matrixRequest(t, engine, fixtures, route, policy, probe.actor, probe.target, probe.signature)
			total++
			results = append(results, fmt.Sprintf("%s=%d", probe.label, got.status))
			rejected := accessDenial || want.status >= http.StatusBadRequest
			if rejected && got.upgradeAttempted {
				t.Fatalf("N-4 VIOLATION: %s, %s reached WebSocket upgrade; stopped after %d probes", route, probe.label, total)
			}
			if rejected && got.status >= http.StatusOK && got.status < http.StatusMultipleChoices {
				t.Fatalf("N-4 VIOLATION: %s, %s -> %d (expected %d); stopped after %d probes", route, probe.label, got.status, want.status, total)
			}
			if accessDenial && !matrixClientError(got.status) {
				failures++
				t.Errorf("%s, %s: HTTP %d; access denial must be 4xx (expected %d)", route, probe.label, got.status, want.status)
				continue
			}
			if want.status != got.status || (want.code != "" && got.code != want.code) ||
				(rejected && (got.hasData || got.code == "")) {
				failures++
				t.Errorf("%s, %s: HTTP %d, code %q, contains data %t; want %d, code %q, reason %q",
					route, probe.label, got.status, got.code, got.hasData, want.status, want.code, want.reason)
			}
		}
		t.Logf("N-4 ROUTE %s | %s | %s | %t | %s", route, policy.access, policy.fixture, policy.middlewareOnly, strings.Join(results, ", "))
	}
	t.Logf("N-4: %d registered routes, %d probes, %d matching, %d mismatches", len(routes), total, total-failures, failures)
}
