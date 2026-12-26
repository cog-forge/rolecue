//go:build integration

package tests

import (
	"context"
	"errors"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	application "github.com/cog-forge/rolecue/api/internal/features/application/service"
	authrepository "github.com/cog-forge/rolecue/api/internal/features/auth/repository"
	authservice "github.com/cog-forge/rolecue/api/internal/features/auth/service"
	evalprovider "github.com/cog-forge/rolecue/api/internal/features/evaluation/provider"
	evaluation "github.com/cog-forge/rolecue/api/internal/features/evaluation/service"
	interview "github.com/cog-forge/rolecue/api/internal/features/interview/service"
	jobposting "github.com/cog-forge/rolecue/api/internal/features/jobposting/service"
	marketplaceservice "github.com/cog-forge/rolecue/api/internal/features/marketplace/service"
	bankdomain "github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	questionbank "github.com/cog-forge/rolecue/api/internal/features/questionbank/service"
	roadmapdomain "github.com/cog-forge/rolecue/api/internal/features/roadmap/domain"
	roadmap "github.com/cog-forge/rolecue/api/internal/features/roadmap/service"
	profiledomain "github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
	roleprofile "github.com/cog-forge/rolecue/api/internal/features/roleprofile/service"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/payos"
	wallet "github.com/cog-forge/rolecue/api/internal/features/wallet/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/provider"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"
)

const matrixOrigin = "http://matrix.example.test"
const matrixPDF = "%PDF-1.4 synthetic content"
const matrixJD = "A backend engineer designs, implements, tests, and supports Go services backed by PostgreSQL. The role includes reviewing schema changes and writing automated tests."

var errMatrixProvider = errors.New("unexpected provider call in access-control test")

type matrixAI struct{}

func (matrixAI) Extract(context.Context, string) (profiledomain.ExtractionCandidate, error) {
	return profiledomain.ExtractionCandidate{}, errMatrixProvider
}
func (matrixAI) Generate(context.Context, bankdomain.GenerationInput, int) (bankdomain.GenerationCandidate, error) {
	return bankdomain.GenerationCandidate{}, errMatrixProvider
}
func (matrixAI) GenerateTopics(context.Context, roadmapdomain.TopicInput) (roadmapdomain.TopicCandidate, error) {
	return roadmapdomain.TopicCandidate{}, errMatrixProvider
}

type matrixPDFParser struct{}

func (matrixPDFParser) Parse(context.Context, []byte) (string, error) { return matrixJD, nil }

// The stores never use a network or log a storage grant. Valid PDF bytes allow Complete to reach
// the repository's own grant check. Other reads supply only synthetic fixture data.
type matrixStore struct{}

func (matrixStore) Upload(context.Context, io.ReadSeeker, string) (string, error) {
	return "", errMatrixProvider
}
func (matrixStore) Download(context.Context, string) (storage.Object, error) {
	return storage.Object{Body: io.NopCloser(strings.NewReader(matrixPDF)), ContentType: "application/pdf", Size: int64(len(matrixPDF))}, nil
}
func (matrixStore) Delete(context.Context, string) error { return errMatrixProvider }
func (matrixStore) PutAt(context.Context, string, io.ReadSeeker, string) error {
	return errMatrixProvider
}
func (matrixStore) PresignGet(context.Context, string, time.Duration) (storage.SignedRequest, error) {
	return storage.SignedRequest{URL: "https://storage.example.test/matrix-object", Method: "GET"}, nil
}
func (matrixStore) PresignGetWithOverrides(ctx context.Context, key string, ttl time.Duration, _ storage.GetOverrides) (storage.SignedRequest, error) {
	return matrixStore{}.PresignGet(ctx, key, ttl)
}
func (matrixStore) PresignPut(context.Context, string, int64, time.Duration) (storage.UploadGrant, error) {
	return storage.UploadGrant{}, errMatrixProvider
}
func (matrixStore) Head(context.Context, string) (storage.ObjectInfo, error) {
	return storage.ObjectInfo{ETag: "matrix", Size: 4, ContentType: "video/webm"}, nil
}
func (matrixStore) ReadPrefix(context.Context, string, int64) ([]byte, error) {
	return []byte{0x1a, 0x45, 0xdf, 0xa3}, nil
}

// Only signature verification delegates to the real local PayOS verifier.
type matrixPayOS struct{ *payos.Client }

func (matrixPayOS) CreatePaymentLink(context.Context, payos.CreateLinkRequest) (payos.CreateLinkResponse, error) {
	return payos.CreateLinkResponse{}, errMatrixProvider
}
func (matrixPayOS) GetPaymentLink(_ context.Context, order int64) (*payos.PaymentLink, error) {
	return &payos.PaymentLink{OrderCode: order, Status: payos.PaymentLinkStatusPending}, nil
}

func mustMatrix[T any](t *testing.T, value T, err error) T {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
	return value
}

func matrixEngine(t *testing.T, pool *pgxpool.Pool, sessions nfrSessions) *gin.Engine {
	t.Helper()
	cfg := &config.Config{
		CORS:      config.CORSConfig{AllowOrigins: []string{matrixOrigin}},
		Interview: config.InterviewConfig{QuestionLimit: 3},
	}
	log := &logger.Logger{Logger: zap.NewNop()}
	auth := authservice.NewService(sessions, authrepository.NewRepository(pool),
		authservice.WithAdminMFA(authservice.AdminMFAPolicy{Required: true}))
	store := matrixStore{}
	model := matrixAI{}

	bankRepo := provider.ProvideQuestionBankRepository(pool, cfg, nil)
	bank, err := questionbank.New(bankRepo, model, 0, 3)
	bank = mustMatrix(t, bank, err)
	roadmapRepo := provider.ProvideRoadmapRepository(pool)
	roads, err := roadmap.New(roadmapRepo, model, bankRepo, bank, bankRepo, 0)
	roads = mustMatrix(t, roads, err)
	profilesRepo := provider.ProvideRoleProfileRepository(pool)
	extraction, err := roleprofile.NewExtractionService(model, 0)
	extraction = mustMatrix(t, extraction, err)
	profiles, err := roleprofile.NewRoleProfileApplication(extraction, profilesRepo, bank, time.Second)
	profiles = mustMatrix(t, profiles, err).WithRoadmap(roads)
	documents := roleprofile.NewRoleProfileDocumentApplication(profilesRepo, store, provider.ProvideUploadFlow(pool, store), matrixPDFParser{})
	postings, err := jobposting.New(provider.ProvideJobPostingRepository(pool, cfg, nil), store, matrixPDFParser{})
	postings = mustMatrix(t, postings, err)
	postingExtraction, err := jobposting.NewExtraction(extraction, time.Second)
	postingExtraction = mustMatrix(t, postingExtraction, err)
	applications, err := application.New(provider.ProvideApplicationRepository(pool, nil), store)
	applications = mustMatrix(t, applications, err)
	evalRepo := provider.ProvideEvaluationRepository(pool, cfg, nil)
	weights, err := evaluation.New(evalRepo, 100)
	weights = mustMatrix(t, weights, err)
	evaluationHandler, err := provider.ProvideEvaluationHandler(weights, evalRepo)
	evaluationHandler = mustMatrix(t, evaluationHandler, err)
	scoring, err := evaluation.NewScoring(evalRepo, evalprovider.NewUnavailableGrader(errMatrixProvider))
	scoring = mustMatrix(t, scoring, err)
	rubrics, err := provider.ProvideRubricService(evalRepo, cache.NewMemoryStore(1024))
	rubrics = mustMatrix(t, rubrics, err)

	setup := provider.ProvideInterviewSetupService(provider.ProvideInterviewSetupRepository(pool))
	interviewRepo := provider.ProvideInterviewRepository(pool)
	interviews, err := interview.New(interviewRepo, interview.Settings{QuestionLimit: 3})
	interviews = mustMatrix(t, interviews, err)
	interviews.SetStartSetup(setup)
	recording, err := interview.NewRecordingService(interviewRepo, store)
	recording = mustMatrix(t, recording, err)
	protectedInterview := &handler.InterviewHandlers{
		Sessions:    handler.NewInterviewHandler(interviews),
		History:     handler.NewInterviewHistoryHandler(interviews),
		Report:      handler.NewInterviewReportHandler(scoring),
		Recording:   handler.NewInterviewRecordingHandler(recording),
		Live:        handler.NewInterviewLiveHandler(interviews, nil, cfg.CORS.AllowOrigins),
		SpeechCheck: &handler.SpeechCheckHandler{},
	}

	paymentClient, err := payos.NewClient("local-fixture", "local-fixture", matrixChecksum)
	paymentClient = mustMatrix(t, paymentClient, err)
	walletService := wallet.NewService(provider.ProvideWalletRepository(pool), matrixPayOS{paymentClient})
	inventory := provider.ProvideInventoryService(provider.ProvideInventoryRepository(pool, nil), store)
	marketplace := marketplaceservice.New(provider.ProvideMarketplaceRepository(pool), store)
	profile := provider.ProvideProfileService(cfg, provider.ProvideProfileRepository(pool), store, provider.ProvideUploadFlow(pool, store))
	account := provider.ProvideAccountService(provider.ProvideAccountRepository(pool), store, applications, cfg, nil)

	// The advice feature is off (no models), but its routes are registered and must keep their access rules.
	hiringAdvice, err := provider.ProvideHiringAdviceService(provider.ProvideHiringAdviceRepository(pool), scoring, nil, nil)
	hiringAdvice = mustMatrix(t, hiringAdvice, err)

	return provider.ProvideRouter(cfg, log,
		handler.NewAuthHandler(auth), provider.ProvideHealthHandler(pool),
		provider.ProvideRoleProfileHandler(profiles, documents, roads), handler.NewProfileHandler(profile),
		handler.NewWalletHandler(walletService), handler.NewQuestionBankHandler(bank, time.Second),
		nil, provider.ProvideOnboardingHandler(auth), nil, handler.NewInventoryHandler(inventory),
		nil, nil, provider.ProvideJobPostingHandler(postings, postingExtraction, jobposting.NewDraftChecks(nil)), nil, nil,
		evaluationHandler, handler.NewApplicationHandler(applications), nil, nil,
		protectedInterview, nil, provider.ProvideAccountHandler(account), handler.NewRubricHandler(rubrics),
		provider.ProvideRoadmapHandler(provider.ProvideRoadmapReadService(roadmapRepo)),
		handler.NewMarketplaceHandler(marketplace), handler.NewInterviewSetupHandler(setup),
		&handler.RecruiterOverviewHandler{},
		provider.ProvideHiringAdviceHandler(hiringAdvice), nil, nil,
		provider.ProvideAICostHandler(cfg, provider.ProvideAICostRepository(pool), provider.ProvideAICostAlerts(provider.ProvideAICostRepository(pool))),
		nil, nil, nil,
	)
}
