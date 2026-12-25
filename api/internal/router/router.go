package router

import (
	"time"

	_ "github.com/cog-forge/rolecue/api/docs"
	"github.com/gin-gonic/gin"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"

	"github.com/cog-forge/rolecue/api/internal/config"
	accounthandler "github.com/cog-forge/rolecue/api/internal/features/account/handler"
	analyticshandler "github.com/cog-forge/rolecue/api/internal/features/analytics/handler"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
)

type Router struct {
	cfg                      *config.Config
	logger                   *logger.Logger
	authHandler              *handler.AuthHandler
	healthHandler            *handler.HealthHandler
	roleProfileHandler       *handler.RoleProfileHandler
	profileHandler           *handler.ProfileHandler
	walletHandler            *handler.WalletHandler
	questionBankHandler      *handler.QuestionBankHandler
	moderationHandler        *handler.ModerationHandler
	onboardingHandler        *handler.OnboardingHandler
	accountsHandler          *handler.AccountsHandler
	inventoryHandler         *handler.InventoryHandler
	avatarCreateHandler      *handler.AvatarCreateHandler
	voiceCatalogHandler      *handler.VoiceCatalogHandler
	jobPostingHandler        *handler.JobPostingHandler
	voiceHandler             *handler.VoiceHandler
	jobBoardHandler          *handler.JobBoardHandler
	evaluationHandler        *handler.EvaluationHandler
	rubricHandler            *handler.RubricHandler
	applicationHandler       *handler.ApplicationHandler
	adminInterviewsHandler   *handler.AdminInterviewsHandler
	adminOverviewHandler     *handler.AdminOverviewHandler
	recruiterOverviewHandler *handler.RecruiterOverviewHandler
	hiringAdviceHandler      *handler.HiringAdviceHandler
	videoAnalysisHandler     *handler.VideoAnalysisHandler
	knowledgeHandler         *handler.KnowledgeHandler
	interviewHandlers        *handler.InterviewHandlers
	llmBudget                llmbudget.Guard
	// roadmapHandler is set with WithRoadmapHandler (KAN-352). Without it the Roadmap read routes are not registered.
	roadmapHandler *handler.RoadmapHandler
	// marketplaceHandler is set with WithMarketplaceHandler (KAN-363/365/367).
	marketplaceHandler *handler.MarketplaceHandler
	// interviewSetupHandler is set with WithInterviewSetupHandler (KAN-231). Without it the setup routes are not registered.
	interviewSetupHandler *handler.InterviewSetupHandler
	// businessSettingsHandler is set with WithBusinessSettingsHandler. Without it the Admin settings routes and the
	// public price read are not registered.
	businessSettingsHandler *handler.AdminBusinessSettingsHandler
	// accountHandler is set with WithAccountHandler, not through NewRouter, so adding it did not change
	// the constructor every router test calls. Without it the /account routes are not registered.
	accountHandler *accounthandler.Handler
	// aiCostHandler is set with WithAICostHandler. Without it the Admin AI cost routes are not registered.
	aiCostHandler *handler.AdminAICostHandler
	// reusableBankHandler is set with WithReusableBankHandler (WS-1A). Without it /recruiter/question-bank routes are not registered.
	reusableBankHandler *handler.ReusableBankHandler
	// analyticsHandler is set with WithAnalyticsHandler (Phase 1 Data Utilization, Goals & Usage).
	analyticsHandler *analyticshandler.Handler
}

// WithAnalyticsHandler adds Candidate/Recruiter goals, coaching insights, hiring intelligence, and per-account usage routes.
func (r *Router) WithAnalyticsHandler(h *analyticshandler.Handler) *Router {
	r.analyticsHandler = h
	return r
}

// WithAICostHandler adds the Admin AI cost routes (KAN-396).
func (r *Router) WithAICostHandler(h *handler.AdminAICostHandler) *Router {
	r.aiCostHandler = h
	return r
}

// WithBusinessSettingsHandler adds the Admin business settings routes and the public price read.
func (r *Router) WithBusinessSettingsHandler(h *handler.AdminBusinessSettingsHandler) *Router {
	r.businessSettingsHandler = h
	return r
}

// WithRubricHandler adds the scoring rubric routes (KAN-326). Without it they are not registered.
func (r *Router) WithRubricHandler(h *handler.RubricHandler) *Router {
	r.rubricHandler = h
	return r
}

// WithRoadmapHandler adds the Learning Roadmap read routes (KAN-352).
func (r *Router) WithRoadmapHandler(h *handler.RoadmapHandler) *Router {
	r.roadmapHandler = h
	return r
}

// WithInterviewSetupHandler adds the persisted pre-interview setup routes (KAN-231).
func (r *Router) WithInterviewSetupHandler(h *handler.InterviewSetupHandler) *Router {
	r.interviewSetupHandler = h
	return r
}

// WithMarketplaceHandler adds the Avatar Marketplace seller, admin and catalog routes.
func (r *Router) WithMarketplaceHandler(h *handler.MarketplaceHandler) *Router {
	r.marketplaceHandler = h
	return r
}

// WithHiringAdviceHandler adds the Recruiter's on-demand AI hiring advice routes.
func (r *Router) WithHiringAdviceHandler(h *handler.HiringAdviceHandler) *Router {
	r.hiringAdviceHandler = h
	return r
}

// WithKnowledgeHandler adds the Recruiter's document library behind reverse questions (KAN-416).
func (r *Router) WithKnowledgeHandler(h *handler.KnowledgeHandler) *Router {
	r.knowledgeHandler = h
	return r
}

// WithVideoAnalysisHandler adds the Recruiter's on-demand AI analysis of a recruitment recording.
func (r *Router) WithVideoAnalysisHandler(h *handler.VideoAnalysisHandler) *Router {
	r.videoAnalysisHandler = h
	return r
}

// WithRecruiterOverviewHandler adds the Recruiter dashboard overview route.
func (r *Router) WithRecruiterOverviewHandler(h *handler.RecruiterOverviewHandler) *Router {
	r.recruiterOverviewHandler = h
	return r
}

// WithAccountHandler enables DELETE /account and GET /account/export (KAN-280, KAN-282).
func (r *Router) WithAccountHandler(h *accounthandler.Handler) *Router {
	r.accountHandler = h
	return r
}

// WithReusableBankHandler adds the Recruiter private reusable Question Bank routes (WS-1A).
func (r *Router) WithReusableBankHandler(h *handler.ReusableBankHandler) *Router {
	r.reusableBankHandler = h
	return r
}

func NewRouter(
	cfg *config.Config,
	logger *logger.Logger,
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
) *Router {
	return &Router{
		cfg:                    cfg,
		logger:                 logger,
		authHandler:            authHandler,
		healthHandler:          healthHandler,
		roleProfileHandler:     roleProfileHandler,
		profileHandler:         profileHandler,
		walletHandler:          walletHandler,
		questionBankHandler:    questionBankHandler,
		moderationHandler:      moderationHandler,
		onboardingHandler:      onboardingHandler,
		accountsHandler:        accountsHandler,
		inventoryHandler:       inventoryHandler,
		avatarCreateHandler:    avatarCreateHandler,
		voiceCatalogHandler:    voiceCatalogHandler,
		jobPostingHandler:      jobPostingHandler,
		voiceHandler:           voiceHandler,
		jobBoardHandler:        jobBoardHandler,
		evaluationHandler:      evaluationHandler,
		applicationHandler:     applicationHandler,
		adminInterviewsHandler: adminInterviewsHandler,
		adminOverviewHandler:   adminOverviewHandler,
		interviewHandlers:      interviewHandlers,
	}
}

// applyTrustedProxies limits whose X-Forwarded-For header c.ClientIP() believes to the configured
// proxies. Gin trusts every peer by default, which lets any client forge its logged address. An
// entry that cannot be parsed (Config.Validate normally stops it first) leaves no proxy trusted.
func (r *Router) applyTrustedProxies(engine *gin.Engine) {
	if err := engine.SetTrustedProxies(r.cfg.Server.TrustedProxies); err != nil {
		_ = engine.SetTrustedProxies(nil)
		if r.logger != nil {
			r.logger.Error("invalid server.trusted_proxies; trusting no proxy", logger.Error(err))
		}
	}
}

func (r *Router) Setup() *gin.Engine {
	if r.cfg.IsProduction() {
		gin.SetMode(gin.ReleaseMode)
	}

	router := gin.New()
	r.applyTrustedProxies(router)

	// Core middlewares
	router.Use(middleware.RequestIDMiddleware(r.logger))
	router.Use(middleware.RecoveryMiddleware(r.logger))
	router.Use(middleware.LoggingMiddleware(r.logger))
	router.Use(middleware.CORSMiddleware(r.cfg.CORS))

	limits := r.requestLimits()

	router.GET("/health", r.healthHandler.Health)
	router.GET("/readyz", r.healthHandler.Readyz)
	// The prices users are charged, public so the marketing pages show what the API charges. It reads the
	// in-memory settings cache, not the database.
	if r.businessSettingsHandler != nil {
		router.GET("/public/pricing", r.businessSettingsHandler.Prices)
	}
	// The API reference is a map of every route, so production does not serve it (404).
	if !r.cfg.IsProduction() {
		router.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))
	}

	auth := router.Group("/auth")
	{
		auth.GET("/me", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), r.authHandler.Me)
	}

	profiles := router.Group("/profile", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins))
	profiles.GET("", r.profileHandler.Get)
	profiles.PATCH("", with(limits.expensive, r.profileHandler.Update)...)
	profiles.POST("/photo-uploads", with(limits.expensive, r.profileHandler.CreatePhotoUpload)...)
	profiles.GET("/photos/:owner/:key", r.profileHandler.ReadPhoto)

	// Auth only, so a user who has not finished onboarding can still leave and take their data.
	if r.accountHandler != nil {
		account := router.Group("/account", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins))
		account.GET("/export", r.accountHandler.Export)
		account.GET("/deletion-requirements", r.accountHandler.Requirements)
		// Rate limited: each attempt may check a password or an authenticator code.
		account.DELETE("", with(limits.expensive, r.accountHandler.Erase)...)
	}

	router.POST("/onboarding/role", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), r.onboardingHandler.SelectRole)

	inventory := router.Group("/inventory", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), middleware.RequireRole("candidate", "recruiter"))
	inventory.GET("", r.inventoryHandler.Summary)
	inventory.POST("/purchase", with(limits.expensive, r.inventoryHandler.PurchaseSlot)...)
	inventory.GET("/avatars", r.inventoryHandler.List)
	inventory.GET("/avatars/:id", r.inventoryHandler.Get)
	inventory.DELETE("/avatars/:id", r.inventoryHandler.Delete)
	inventory.POST("/avatars", with(limits.expensive, r.avatarCreateHandler.Create)...)
	inventory.POST("/avatars/vrm-uploads", with(limits.expensive, r.avatarCreateHandler.CreateVRMUpload)...)
	inventory.POST("/avatars/vrm-uploads/:uploadId/complete", with(limits.expensive, r.avatarCreateHandler.CompleteVRMUpload)...)

	if r.marketplaceHandler != nil {
		market := router.Group("/marketplace", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), middleware.RequireRole("candidate", "recruiter"))
		market.GET("/listings", r.marketplaceHandler.Catalog)
		market.GET("/listings/:id", r.marketplaceHandler.CatalogItem)
		market.GET("/listings/:id/preview", r.marketplaceHandler.CatalogPreview)
		market.GET("/listings/:id/preview-model", with(limits.expensive, r.marketplaceHandler.CatalogModelPreview)...)
		market.POST("/listings/:id/purchase", with(limits.expensive, r.marketplaceHandler.Purchase)...)
		market.GET("/eligible-avatars", r.marketplaceHandler.EligibleAvatars)
		market.GET("/my-listings", r.marketplaceHandler.MyListings)
		market.POST("/my-listings", r.marketplaceHandler.Create)
		market.GET("/my-listings/:id", r.marketplaceHandler.MyListing)
		market.GET("/my-listings/:id/preview", r.marketplaceHandler.MyListingPreview)
		market.PUT("/my-listings/:id/preview", with(limits.expensive, r.marketplaceHandler.SaveMyListingPreview)...)
		market.GET("/my-listings/:id/preview-source", r.marketplaceHandler.MyListingPreviewSource)
		market.PUT("/my-listings/:id", r.marketplaceHandler.Edit)
		market.POST("/my-listings/:id/submit", r.marketplaceHandler.Submit)
		market.POST("/my-listings/:id/delist", r.marketplaceHandler.Delist)
	}

	profilesJD := router.Group("/role-profiles", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding())
	profilesJD.POST("", with(limits.expensive, r.roleProfileHandler.Create)...)
	profilesJD.POST("/uploads", with(limits.expensive, r.roleProfileHandler.CreateUpload)...)
	profilesJD.POST("/uploads/:id/complete", with(limits.expensive, r.roleProfileHandler.CompleteUpload)...)
	profilesJD.GET("", r.roleProfileHandler.List)
	profilesJD.GET("/:id", r.roleProfileHandler.Get)
	profilesJD.GET("/:id/document", r.roleProfileHandler.Document)
	profilesJD.PUT("/:id", r.roleProfileHandler.Save)
	profilesJD.DELETE("/:id", r.roleProfileHandler.Delete)
	profilesJD.POST("/:id/analyze", with(limits.llm, r.roleProfileHandler.Analyze)...)
	profilesJD.POST("/:id/confirm", with(limits.llm, r.roleProfileHandler.Confirm)...)
	profilesJD.POST("/:id/roadmap/retry", with(limits.llm, r.roleProfileHandler.RetryRoadmap)...)
	profilesJD.POST("/:id/roadmap/regenerate", with(limits.llm, r.roleProfileHandler.RegenerateRoadmap)...)

	// Learning Roadmap read API (KAN-352): Candidate only, owner of the Role Profile.
	if r.roadmapHandler != nil {
		profilesJD.GET("/:id/roadmap", r.roadmapHandler.Get)
		profilesJD.GET("/:id/roadmap/items/:item_id/history", r.roadmapHandler.History)
	}
	if r.analyticsHandler != nil {
		profilesJD.GET("/:id/goal", middleware.RequireRole("candidate"), r.analyticsHandler.GetCandidateGoal)
		profilesJD.PUT("/:id/goal", middleware.RequireRole("candidate"), r.analyticsHandler.PutCandidateGoal)
		profilesJD.DELETE("/:id/goal", middleware.RequireRole("candidate"), r.analyticsHandler.DeleteCandidateGoal)
		profilesJD.GET("/:id/insights", middleware.RequireRole("candidate"), r.analyticsHandler.CandidateRoleInsights)

		candidateAnalytics := router.Group("/candidate", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), middleware.RequireRole("candidate"))
		candidateAnalytics.GET("/overview/insights", r.analyticsHandler.CandidateOverviewInsights)

		router.GET("/account/usage", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), r.analyticsHandler.AccountUsage)
	}

	// Pre-interview setup (KAN-231): Candidate only. It saves choices and reports readiness; it never starts an
	// interview, debits coins or uses a recruitment slot.
	if r.interviewSetupHandler != nil {
		setups := router.Group("/interview-setups", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), middleware.RequireRole("candidate"))
		setups.GET("/practice/:id", r.interviewSetupHandler.GetPractice)
		setups.PUT("/practice/:id", r.interviewSetupHandler.PutPractice)
		setups.GET("/recruitment/:id", r.interviewSetupHandler.GetRecruitment)
		setups.PUT("/recruitment/:id", r.interviewSetupHandler.PutRecruitment)
	}

	wallet := router.Group("/wallet", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding())
	{
		wallet.GET("", r.walletHandler.GetWallet)
		wallet.GET("/transactions", r.walletHandler.ListTransactions)
		wallet.GET("/packages", r.walletHandler.ListPackages)
		wallet.POST("/deposit/checkout", with(limits.expensive, r.walletHandler.CreateDepositCheckout)...)
		wallet.POST("/deposit/sync", with(limits.expensive, r.walletHandler.SyncDepositStatus)...)
	}

	router.POST("/wallet/webhook/payos", r.walletHandler.HandlePayOSWebhook)

	jobPostings := router.Group("/job-postings", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding())
	jobPostings.POST("", with(limits.expensive, r.jobPostingHandler.Create)...)
	jobPostings.POST("/extract", with(limits.llm, r.jobPostingHandler.Extract)...)
	jobPostings.POST("/check-draft", with(limits.llm, r.jobPostingHandler.CheckDraft)...)
	jobPostings.POST("/documents", with(limits.expensive, r.jobPostingHandler.UploadDocument)...)
	jobPostings.POST("/document-uploads", with(limits.expensive, r.jobPostingHandler.CreateDocumentUpload)...)
	jobPostings.POST("/document-uploads/:uploadId/complete", with(limits.expensive, r.jobPostingHandler.CompleteDocumentUpload)...)
	jobPostings.GET("", r.jobPostingHandler.List)
	jobPostings.GET("/quota", r.jobPostingHandler.Quota)
	jobPostings.GET("/locations", middleware.RequireRole("recruiter"), r.jobBoardHandler.Locations)
	jobPostings.GET("/:id", r.jobPostingHandler.Get)
	jobPostings.PATCH("/:id", r.jobPostingHandler.Update)
	jobPostings.POST("/:id/question-impact", with(limits.llm, r.jobPostingHandler.QuestionImpact)...)
	jobPostings.POST("/:id/submit", r.jobPostingHandler.Submit)
	jobPostings.POST("/:id/resubmit", r.jobPostingHandler.Resubmit)
	jobPostings.POST("/:id/withdraw", r.jobPostingHandler.Withdraw)
	jobPostings.DELETE("/:id", r.jobPostingHandler.Delete)
	jobPostings.GET("/:id/document", r.jobPostingHandler.Document)
	jobPostings.GET("/:id/questions", r.questionBankHandler.List)
	jobPostings.POST("/:id/questions/generate", with(limits.llmRateOnly, r.questionBankHandler.Generate)...)
	jobPostings.POST("/:id/questions/import", with(limits.expensive, r.questionBankHandler.Import)...)
	jobPostings.POST("/:id/questions/apply-rubric", r.questionBankHandler.ApplyRubric)
	jobPostings.POST("/:id/questions", r.questionBankHandler.Add)
	jobPostings.PATCH("/:id/questions/:questionId", r.questionBankHandler.Update)
	jobPostings.DELETE("/:id/questions/:questionId", r.questionBankHandler.Delete)
	// Evaluation weights are separate from the question bank above.
	jobPostings.GET("/:id/evaluation-weights", r.evaluationHandler.Weights)
	jobPostings.PUT("/:id/evaluation-weights", r.evaluationHandler.ReplaceWeights)
	jobPostings.DELETE("/:id/evaluation-weights", r.evaluationHandler.ResetWeights)
	jobPostings.GET("/:id/applications", r.applicationHandler.ListForPosting)
	jobPostings.GET("/:id/applications/:applicationId", r.applicationHandler.Detail)
	jobPostings.POST("/:id/applications/:applicationId/approve-cv", r.applicationHandler.ApproveCV)
	jobPostings.POST("/:id/applications/:applicationId/reject-cv", r.applicationHandler.RejectCV)
	jobPostings.POST("/:id/close-intake", r.applicationHandler.CloseIntake)
	jobPostings.GET("/:id/interview-capacity", r.applicationHandler.CapacityState)
	jobPostings.POST("/:id/interview-capacity", r.applicationHandler.FundCapacity)
	// Role checks live in each service: decision, ai-advice, video-analysis and reverse-questions answer a
	// non-recruiter role with 403 and another recruiter who does not own the posting with 404. Recording and
	// transcript below conceal existence from every non-owner (including wrong roles) with 404, so this group
	// carries no RequireRole middleware.
	jobPostings.POST("/:id/applications/:applicationId/decision", r.applicationHandler.Decide)
	// AI hiring advice, on the Recruiter's request only (403 for non-recruiters, 404 for non-owning recruiters).
	// Asking runs two models, so it shares the LLM rate limit; the service charges the daily budget itself, after
	// its cache and ownership checks, so the route must not charge it a second time.
	if r.hiringAdviceHandler != nil {
		jobPostings.GET("/:id/applications/:applicationId/ai-advice", r.hiringAdviceHandler.Get)
		jobPostings.POST("/:id/applications/:applicationId/ai-advice", with(limits.llmRateOnly, r.hiringAdviceHandler.Generate)...)
	}
	// AI analysis of the recording, on the Recruiter's request only (403 for non-recruiters, 404 for non-owning
	// recruiters). Asking sends the whole video to the analyzer, so it shares the expensive rate limit.
	if r.videoAnalysisHandler != nil {
		jobPostings.GET("/:id/applications/:applicationId/video-analysis", r.videoAnalysisHandler.Get)
		jobPostings.POST("/:id/applications/:applicationId/video-analysis", with(limits.expensive, r.videoAnalysisHandler.Request)...)
	}
	// Reverse questions (KAN-416): the documents a posting answers from, and the Recruiter's test box, which makes
	// one model call and so shares the LLM rate limit; the answer service charges the daily budget only when it
	// calls the model (403 for non-recruiters, 404 for non-owning recruiters).
	if r.knowledgeHandler != nil {
		jobPostings.GET("/:id/knowledge-documents", r.knowledgeHandler.PostingDocuments)
		jobPostings.PUT("/:id/knowledge-documents", r.knowledgeHandler.SetPostingDocuments)
		jobPostings.POST("/:id/reverse-preview", with(limits.llmRateOnly, r.knowledgeHandler.Preview)...)
		jobPostings.GET("/:id/applications/:applicationId/reverse-questions", r.knowledgeHandler.CandidateQuestions)
	}
	// Recording and transcript answer every non-owner (including wrong roles) with 404 from the service.
	jobPostings.GET("/:id/applications/:applicationId/recording", r.interviewHandlers.Recording.Recording)
	jobPostings.GET("/:id/applications/:applicationId/transcript", r.interviewHandlers.Recording.Transcript)
	if r.analyticsHandler != nil {
		jobPostings.GET("/:id/goal", middleware.RequireRole("recruiter"), r.analyticsHandler.GetRecruiterGoal)
		jobPostings.PUT("/:id/goal", middleware.RequireRole("recruiter"), r.analyticsHandler.PutRecruiterGoal)
		jobPostings.DELETE("/:id/goal", middleware.RequireRole("recruiter"), r.analyticsHandler.DeleteRecruiterGoal)
		jobPostings.GET("/:id/intelligence", middleware.RequireRole("recruiter"), r.analyticsHandler.JobPostingIntelligence)
		jobPostings.GET("/:id/preflight", middleware.RequireRole("recruiter"), r.analyticsHandler.JobPostingPreFlight)
		jobPostings.GET("/:id/applications/:applicationId/video-timeline", middleware.RequireRole("recruiter"), r.analyticsHandler.ApplicationVideoTimeline)
	}

	// The Recruiter's document library behind reverse questions (KAN-416).
	if r.knowledgeHandler != nil {
		knowledge := router.Group("/knowledge-documents", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), middleware.RequireRole("recruiter"))
		knowledge.GET("", r.knowledgeHandler.List)
		knowledge.POST("", with(limits.expensive, r.knowledgeHandler.Upload)...)
		knowledge.POST("/uploads", with(limits.expensive, r.knowledgeHandler.CreateUpload)...)
		knowledge.GET("/:documentId/passages", r.knowledgeHandler.Passages)
		knowledge.POST("/:documentId/approve", r.knowledgeHandler.Approve)
		knowledge.POST("/:documentId/retry", r.knowledgeHandler.Retry)
		knowledge.DELETE("/:documentId", r.knowledgeHandler.Delete)
	}

	// The Recruiter's Applications across all of their postings. /applications stays free for the
	// Candidate's own list.
	recruiter := router.Group("/recruiter", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), middleware.RequireRole("recruiter"))
	recruiter.GET("/applications", r.applicationHandler.ListOwn)
	recruiter.GET("/applications/pending-count", r.applicationHandler.CountPendingOwn)
	if r.evaluationHandler != nil && r.evaluationHandler.GradeBands != nil {
		bands := r.evaluationHandler.GradeBands
		recruiter.GET("/grade-bands", bands.Get)
		recruiter.PUT("/grade-bands", bands.Replace)
		recruiter.DELETE("/grade-bands", bands.Reset)
	}
	if r.recruiterOverviewHandler != nil {
		recruiter.GET("/overview", r.recruiterOverviewHandler.Get)
	}
	if r.reusableBankHandler != nil {
		recruiter.GET("/question-bank", r.reusableBankHandler.List)
		if r.analyticsHandler != nil {
			recruiter.GET("/question-bank/analytics", r.analyticsHandler.ReusableBankAnalytics)
		}
		recruiter.GET("/question-bank/tags", r.reusableBankHandler.ListTags)
		recruiter.GET("/question-bank/topics", r.reusableBankHandler.ListTopics)
		recruiter.POST("/question-bank/topics", r.reusableBankHandler.CreateTopic)
		recruiter.PATCH("/question-bank/topics/:id", r.reusableBankHandler.RenameTopic)
		recruiter.DELETE("/question-bank/topics/:id", r.reusableBankHandler.DeleteTopic)
		recruiter.POST("/question-bank", r.reusableBankHandler.Create)
		recruiter.PATCH("/question-bank/:id", r.reusableBankHandler.Update)
		recruiter.DELETE("/question-bank/:id", r.reusableBankHandler.Delete)
		recruiter.POST("/question-bank/bulk-save/preview", with(limits.expensive, r.reusableBankHandler.BulkSavePreview)...)
		recruiter.POST("/question-bank/bulk-save/classify", with(limits.expensive, r.reusableBankHandler.BulkSaveClassify)...)
		recruiter.POST("/question-bank/bulk-save/confirm", with(limits.expensive, r.reusableBankHandler.BulkSaveConfirm)...)
	}
	if r.reusableBankHandler != nil && r.reusableBankHandler.QB2 != nil {
		qb := r.reusableBankHandler.QB2
		recruiter.POST("/question-bank/search", qb.Search)
		recruiter.GET("/question-bank/fields", qb.Fields)
		recruiter.PUT("/question-bank/pinned-fields", qb.SetPinned)
		recruiter.GET("/question-bank/fields/:key/options", qb.FieldOptions)
		recruiter.GET("/question-bank/saved-filters", qb.ListSavedFilters)
		recruiter.POST("/question-bank/saved-filters", qb.CreateSavedFilter)
		recruiter.PATCH("/question-bank/saved-filters/:id", qb.UpdateSavedFilter)
		recruiter.DELETE("/question-bank/saved-filters/:id", qb.DeleteSavedFilter)
		recruiter.GET("/question-bank/labels", qb.ListLabels)
		recruiter.POST("/question-bank/labels", qb.CreateLabel)
		recruiter.PATCH("/question-bank/labels/:id", qb.UpdateLabel)
		recruiter.DELETE("/question-bank/labels/:id", qb.DeleteLabel)
		recruiter.GET("/question-bank/custom-fields", qb.ListFieldDefs)
		recruiter.POST("/question-bank/custom-fields", qb.CreateFieldDef)
		recruiter.PATCH("/question-bank/custom-fields/:id", qb.UpdateFieldDef)
		recruiter.DELETE("/question-bank/custom-fields/:id", qb.DeleteFieldDef)
		recruiter.GET("/question-bank/options", qb.ListOptions)
		recruiter.POST("/question-bank/options/:kind", qb.CreateOption)
		recruiter.PUT("/question-bank/options/:kind/order", qb.ReorderOptions)
		recruiter.PATCH("/question-bank/options/:kind/:key", qb.UpdateOption)
		recruiter.POST("/question-bank/options/:kind/:key/reset", qb.ResetOption)
		recruiter.DELETE("/question-bank/options/:kind/:key", qb.DeleteOption)
		recruiter.GET("/question-bank/preferences", qb.GetPreferences)
		recruiter.PUT("/question-bank/preferences", qb.SetPreferences)
		recruiter.POST("/question-bank/bulk/archive", with(limits.expensive, qb.BulkArchive)...)
		recruiter.POST("/question-bank/bulk/restore", with(limits.expensive, qb.BulkRestore)...)
		recruiter.POST("/question-bank/bulk/edit", with(limits.expensive, qb.BulkEdit)...)
		recruiter.GET("/question-bank/entitlements", qb.MyEntitlements)
		recruiter.GET("/question-bank/capacity", qb.CapacityStatus)
		recruiter.POST("/question-bank/capacity/purchase", qb.PurchaseCapacity)
		recruiter.GET("/question-bank/limit-requests", qb.MyLimitRequests)
		recruiter.POST("/question-bank/limit-requests", qb.RequestLimit)
		recruiter.DELETE("/question-bank/limit-requests/:id", qb.CancelLimitRequest)
		recruiter.GET("/question-bank/:id", qb.Get)
		recruiter.PATCH("/question-bank/:id/work-item", qb.Patch)
		recruiter.POST("/question-bank/:id/restore-variant", qb.RestoreVariant)
		recruiter.GET("/question-bank/:id/events", qb.Events)
		recruiter.GET("/question-bank/:id/versions", qb.Versions)
		recruiter.POST("/question-bank/:id/versions/:version/revert", qb.Revert)
		recruiter.GET("/question-bank/:id/performance", qb.Performance)
		recruiter.GET("/question-bank/:id/links", qb.Links)
		recruiter.POST("/question-bank/:id/links", qb.AddLink)
		recruiter.DELETE("/question-bank/:id/links/:linkId", qb.RemoveLink)
	}

	// Scoring rubrics (KAN-326). Admins manage the system rubrics and Recruiters their own; the service applies
	// the ownership rules, this group only keeps Candidates out.
	if r.rubricHandler != nil {
		rubrics := router.Group("/rubrics", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), middleware.RequireRole("admin", "recruiter"))
		rubrics.GET("", r.rubricHandler.List)
		rubrics.POST("", r.rubricHandler.Create)
		rubrics.GET("/:id", r.rubricHandler.Get)
		rubrics.PATCH("/:id", r.rubricHandler.Update)
		rubrics.DELETE("/:id", r.rubricHandler.Delete)
		rubrics.POST("/:id/copies", r.rubricHandler.Copy)
	}

	router.GET("/evaluation-metrics", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), r.evaluationHandler.Metrics)

	router.GET("/voices", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), r.voiceHandler.List)
	router.GET("/voices/:id/preview", with(append([]gin.HandlerFunc{r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding()}, limits.expensive...), r.voiceHandler.Preview)...)

	// The job board shows Candidates the open Job Postings; /job-postings stays the Recruiter's own list.
	jobBoard := router.Group("/job-board", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), middleware.RequireRole("candidate"))
	jobBoard.GET("", r.jobBoardHandler.List)
	jobBoard.GET("/locations", r.jobBoardHandler.Locations)
	jobBoard.GET("/:id", r.jobBoardHandler.Get)
	// Submitting an application uploads up to 5 MB to S3 before the DB insert, so rate-limit it as expensive.
	jobBoard.POST("/:id/applications", with(limits.expensive, r.applicationHandler.Apply)...)
	jobBoard.POST("/:id/applications/cv-uploads", with(limits.expensive, r.applicationHandler.CreateCVUpload)...)

	// The Candidate's own Applications. /recruiter/applications is the Recruiter's view.
	candidateApplications := router.Group("/applications", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding(), middleware.RequireRole("candidate"))
	candidateApplications.GET("", r.applicationHandler.ListMine)
	candidateApplications.GET("/:id", r.applicationHandler.DetailMine)
	candidateApplications.GET("/:id/interviewer", r.applicationHandler.CompanyInterviewer)

	// Interview sessions. Roles are checked in the services: sessions, history and recording are
	// Candidate only (403 otherwise); the report is readable by the owning Candidate or Recruiter and
	// answers anyone else with 404.
	interviews := router.Group("/interviews", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireOnboarding())
	// Completing a session can start an LLM evaluation, so it is limited per user on top of the attempts
	// cap (KAN-259): a burst of five covers double clicks and reconnects, then one every 12 seconds.
	completeLimiter := middleware.NewUserRateLimiter(12*time.Second, 5)
	interviews.POST("", with(limits.expensive, r.interviewHandlers.Sessions.Create)...)
	// The preflight speech check runs a short recording through the live speech-to-text engine. It costs
	// provider time without an LLM call, so it takes the expensive chain (per-IP and per-user limits).
	interviews.POST("/speech-check", with(limits.expensive, r.interviewHandlers.SpeechCheck.Check)...)
	interviews.GET("", r.interviewHandlers.History.List)
	// What a practice session would cost this Candidate now, their own price included (U24). A static segment,
	// so it wins over GET /:id.
	interviews.GET("/practice-price", r.interviewHandlers.Sessions.PracticePrice)
	interviews.GET("/:id", r.interviewHandlers.Sessions.Get)
	interviews.GET("/:id/interviewer", r.applicationHandler.SessionCompanyInterviewer)
	interviews.POST("/:id/resume", r.interviewHandlers.Sessions.Resume)
	interviews.POST("/:id/turns", r.interviewHandlers.Sessions.AppendTurn)
	interviews.POST("/:id/complete", with(append([]gin.HandlerFunc{completeLimiter.Middleware()}, limits.llmOwnLimiter...), r.interviewHandlers.Sessions.Complete)...)
	// The live interview socket (docs/interview-ws-protocol.md). It checks Origin itself, because
	// RequireAuth checks it only for writes and a WebSocket handshake is a GET.
	interviews.GET("/:id/live", r.interviewHandlers.Live.Live)
	// Voice interruption (KAN-419): the browser streams the mic here while the interviewer speaks.
	interviews.GET("/:id/listen", r.interviewHandlers.Live.Listen)
	interviews.GET("/:id/report", r.interviewHandlers.Report.Get)
	if r.analyticsHandler != nil {
		interviews.GET("/:id/delta", middleware.RequireRole("candidate"), r.analyticsHandler.InterviewDelta)
	}
	interviews.GET("/:id/recording", r.interviewHandlers.Recording.Status)
	interviews.POST("/:id/recording", with(limits.expensive, r.interviewHandlers.Recording.CreateUpload)...)
	interviews.POST("/:id/recording/complete", with(limits.expensive, r.interviewHandlers.Recording.CompleteUpload)...)

	quota := router.Group("/quota-requests", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireRole("candidate", "recruiter"))
	quota.GET("", r.accountsHandler.Quotas)
	quota.POST("", with(limits.expensive, r.accountsHandler.RequestQuota)...)
	// Every admin route sits under /admin so one role check guards the whole group.
	admin := router.Group("/admin", r.authHandler.RequireAuth(r.cfg.CORS.AllowOrigins), middleware.RequireRole("admin"))
	admin.GET("/quota-requests", r.accountsHandler.PendingQuotas)
	admin.POST("/quota-requests/:id/decision", r.accountsHandler.DecideQuota)
	admin.GET("/users", r.accountsHandler.List)
	admin.GET("/users/:id", r.accountsHandler.Get)
	admin.POST("/users/:id/lock", r.accountsHandler.Lock)
	admin.POST("/users/:id/unlock", r.accountsHandler.Unlock)
	admin.POST("/users/:id/wallet/adjust", with(limits.expensive, r.accountsHandler.AdjustWallet)...)
	admin.PATCH("/users/:id/config", r.accountsHandler.UpdateConfig)
	admin.GET("/users/:id/audit-logs", r.accountsHandler.ListAuditLogs)
	if r.analyticsHandler != nil {
		admin.GET("/users/:id/usage", r.analyticsHandler.AdminAccountUsage)
		admin.GET("/analytics/unit-economics", r.analyticsHandler.AdminUnitEconomics)
		admin.GET("/analytics/anomalies", r.analyticsHandler.AdminAnomalies)
		admin.GET("/analytics/voice-health", r.analyticsHandler.AdminVoiceHealth)
	}
	admin.GET("/job-postings", r.moderationHandler.List)
	admin.GET("/job-postings/:id", r.moderationHandler.Get)
	admin.POST("/job-postings/:id/ai-review", with(limits.llm, r.moderationHandler.ReviewWithAI)...)
	admin.PATCH("/job-postings/:id/questions/:questionId/comment", r.moderationHandler.CommentQuestion)
	admin.POST("/job-postings/:id/approve", r.moderationHandler.Approve)
	admin.POST("/job-postings/:id/reject", r.moderationHandler.Reject)
	admin.GET("/overview", r.adminOverviewHandler.Get)
	if r.reusableBankHandler != nil && r.reusableBankHandler.QB2 != nil {
		qb := r.reusableBankHandler.QB2
		admin.GET("/entitlements/definitions", qb.AdminDefinitions)
		admin.GET("/question-bank/limit-requests", qb.AdminLimitRequests)
		admin.POST("/question-bank/limit-requests/:id/decision", qb.AdminDecideLimitRequest)
		admin.PUT("/entitlements/definitions/:key", qb.AdminSetDefault)
		admin.GET("/entitlements/plans", qb.AdminPlans)
		admin.PUT("/entitlements/plans/:tier/:key", qb.AdminSetPlan)
		admin.GET("/users/:id/entitlements", qb.AdminAccount)
		admin.PUT("/users/:id/entitlements/:key", qb.AdminSetOverride)
		admin.DELETE("/users/:id/entitlements/:key", qb.AdminClearOverride)
		admin.GET("/question-bank/labels", qb.AdminListLabels)
		admin.POST("/question-bank/labels", qb.AdminCreateLabel)
		admin.PATCH("/question-bank/labels/:id", qb.AdminUpdateLabel)
		admin.DELETE("/question-bank/labels/:id", qb.AdminDeleteLabel)
		admin.GET("/question-bank/custom-fields", qb.AdminListFieldDefs)
		admin.POST("/question-bank/custom-fields", qb.AdminCreateFieldDef)
		admin.PATCH("/question-bank/custom-fields/:id", qb.AdminUpdateFieldDef)
		admin.DELETE("/question-bank/custom-fields/:id", qb.AdminDeleteFieldDef)
	}
	if r.reusableBankHandler != nil {
		admin.GET("/question-topics", r.reusableBankHandler.AdminListTopics)
		admin.POST("/question-topics", r.reusableBankHandler.AdminCreateTopic)
		admin.PATCH("/question-topics/:id", r.reusableBankHandler.AdminUpdateTopic)
		admin.DELETE("/question-topics/:id", r.reusableBankHandler.AdminDeleteTopic)
		admin.GET("/classification-frameworks", r.reusableBankHandler.AdminListFrameworks)
		admin.POST("/classification-frameworks", r.reusableBankHandler.AdminCreateFramework)
		admin.PATCH("/classification-frameworks/:id", r.reusableBankHandler.AdminUpdateFramework)
		admin.POST("/classification-frameworks/:id/set-default", r.reusableBankHandler.AdminSetDefaultFramework)
		admin.DELETE("/classification-frameworks/:id", r.reusableBankHandler.AdminDeleteFramework)
	}
	if r.marketplaceHandler != nil {
		admin.GET("/marketplace/listings", r.marketplaceHandler.AdminList)
		admin.GET("/marketplace/listings/:id", r.marketplaceHandler.AdminGet)
		admin.GET("/marketplace/listings/:id/preview", r.marketplaceHandler.AdminPreview)
		admin.POST("/marketplace/listings/:id/approve", r.marketplaceHandler.Approve)
		admin.POST("/marketplace/listings/:id/reject", r.marketplaceHandler.Reject)
		admin.POST("/marketplace/listings/:id/suspend", r.marketplaceHandler.Suspend)
	}
	admin.GET("/access-audit", r.interviewHandlers.Recording.AccessAudit)
	if r.aiCostHandler != nil {
		r.aiCostHandler.Register(admin.Group("/ai-costs"))
	}
	if r.businessSettingsHandler != nil {
		admin.GET("/business-settings", r.businessSettingsHandler.Get)
		admin.PUT("/business-settings", r.businessSettingsHandler.Put)
	}
	admin.GET("/interview-guidelines", r.interviewHandlers.Guidelines.Get)
	admin.PUT("/interview-guidelines", r.interviewHandlers.Guidelines.Put)
	admin.GET("/interviews", r.adminInterviewsHandler.List)
	admin.GET("/interviews/:id", r.adminInterviewsHandler.Get)
	admin.GET("/voices", r.voiceCatalogHandler.List)
	admin.POST("/voices/sync", r.voiceCatalogHandler.Sync)
	admin.GET("/voices/:id", r.voiceCatalogHandler.Get)
	admin.DELETE("/voices/:id", r.voiceCatalogHandler.Remove)
	admin.PATCH("/voices/:id/activate", r.voiceCatalogHandler.Activate)
	admin.GET("/billing/summary", r.walletHandler.AdminGetBillingSummary)
	admin.GET("/billing/transactions", r.walletHandler.AdminListBillingTransactions)
	admin.GET("/billing/transactions/:id", r.walletHandler.AdminGetBillingTransaction)
	admin.GET("/billing/export", r.walletHandler.AdminExportBillingCSV)
	admin.GET("/billing/revenue-report", r.walletHandler.AdminGetRevenueReport)
	return router
}
