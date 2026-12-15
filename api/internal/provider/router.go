package provider

import (
	"github.com/gin-gonic/gin"

	"github.com/cog-forge/rolecue/api/internal/config"
	accounthandler "github.com/cog-forge/rolecue/api/internal/features/account/handler"
	analyticshandler "github.com/cog-forge/rolecue/api/internal/features/analytics/handler"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/router"
	"github.com/cog-forge/rolecue/api/internal/server"
)

func ProvideRouter(
	cfg *config.Config,
	log *logger.Logger,
	authHandler *handler.AuthHandler,
	healthHandler *handler.HealthHandler,
	roleProfileHandler *handler.RoleProfileHandler,
	profileHandler *handler.ProfileHandler,
	walletHandler *handler.WalletHandler,
	questionBankHandler *handler.QuestionBankHandler,
	moderationHandler *handler.ModerationHandler,
	onboardingHandler *handler.OnboardingHandler,
	accountsHandler *handler.AccountsHandler,
	inventoryHandler *handler.InventoryHandler,
	avatarCreateHandler *handler.AvatarCreateHandler,
	voiceCatalogHandler *handler.VoiceCatalogHandler,
	jobPostingHandler *handler.JobPostingHandler,
	voiceHandler *handler.VoiceHandler,
	jobBoardHandler *handler.JobBoardHandler,
	evaluationHandler *handler.EvaluationHandler,
	applicationHandler *handler.ApplicationHandler,
	adminInterviewsHandler *handler.AdminInterviewsHandler,
	adminOverviewHandler *handler.AdminOverviewHandler,
	interviewHandlers *handler.InterviewHandlers,
	llmBudget llmbudget.Guard,
	accountHandler *accounthandler.Handler,
	rubricHandler *handler.RubricHandler,
	roadmapHandler *handler.RoadmapHandler,
	marketplaceHandler *handler.MarketplaceHandler,
	interviewSetupHandler *handler.InterviewSetupHandler,
	recruiterOverviewHandler *handler.RecruiterOverviewHandler,
	hiringAdviceHandler *handler.HiringAdviceHandler,
	videoAnalysisHandler *handler.VideoAnalysisHandler,
	businessSettingsHandler *handler.AdminBusinessSettingsHandler,
	aiCostHandler *handler.AdminAICostHandler,
	reusableBankHandler *handler.ReusableBankHandler,
	knowledgeHandler *handler.KnowledgeHandler,
	analyticsHandler *analyticshandler.Handler,
) *gin.Engine {
	appRouter := router.NewRouter(cfg, log, authHandler, healthHandler, roleProfileHandler, profileHandler, walletHandler, questionBankHandler, moderationHandler, onboardingHandler, accountsHandler, inventoryHandler, avatarCreateHandler, voiceCatalogHandler, jobPostingHandler, voiceHandler, jobBoardHandler, evaluationHandler, applicationHandler, adminInterviewsHandler, adminOverviewHandler, interviewHandlers).WithLLMBudget(llmBudget)
	return appRouter.WithAccountHandler(accountHandler).WithRubricHandler(rubricHandler).WithRoadmapHandler(roadmapHandler).WithMarketplaceHandler(marketplaceHandler).WithInterviewSetupHandler(interviewSetupHandler).WithRecruiterOverviewHandler(recruiterOverviewHandler).WithHiringAdviceHandler(hiringAdviceHandler).WithVideoAnalysisHandler(videoAnalysisHandler).WithBusinessSettingsHandler(businessSettingsHandler).WithAICostHandler(aiCostHandler).WithReusableBankHandler(reusableBankHandler).WithKnowledgeHandler(knowledgeHandler).WithAnalyticsHandler(analyticsHandler).Setup()
}

func ProvideHTTPServer(
	cfg *config.Config,
	engine *gin.Engine,
	log *logger.Logger,
) *server.Server {
	return server.NewServer(cfg.Server, engine, log)
}
