package api

import (
	"net/http"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/api/handlers"
	"github.com/aiturn/everyup/internal/api/middleware"
	apiroutes "github.com/aiturn/everyup/internal/api/routes"
	"github.com/aiturn/everyup/internal/checker"
	"github.com/aiturn/everyup/internal/collector"
	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/filesystem"
)

// SetupRoutes configures all API routes
func SetupRoutes(app *fiber.App, scheduler *checker.Scheduler, collectorMgr *collector.CollectorManager, ruleEvaluator *alerter.RuleEvaluator, serviceEvaluator *alerter.ServiceRuleEvaluator, allowOrigins string, serverMode string) {
	// Apply global middleware
	app.Use(middleware.Recovery(serverMode))
	app.Use(middleware.Logger())
	app.Use(middleware.CORS(allowOrigins, serverMode))
	app.Use(middleware.SecurityHeaders(serverMode))
	app.Use(middleware.RefuseCompressedBodies("/api/v1/otlp/"))

	// API routes
	api := app.Group("/api/v1")

	// Health endpoints — open to all
	healthHandler := handlers.NewHealthHandler()
	api.Get("/health", healthHandler.Health)
	api.Get("/version", healthHandler.Version)

	// Auth endpoints — public (no token required, rate-limited)
	authHandler := handlers.NewAuthHandler()
	authLimiter := middleware.AuthRateLimiter()
	api.Get("/auth/setup/status", authHandler.SetupStatus)
	api.Post("/auth/setup", authLimiter, authHandler.Setup)
	api.Post("/auth/login", authLimiter, authHandler.Login)
	api.Post("/auth/logout", authHandler.Logout)
	// Invite and password-reset links: the token in the path is the credential.
	linkLimiter := middleware.AuthLinkRateLimiter()
	for _, path := range []string{"/auth/invite/:token", "/auth/reset-link/:token"} {
		api.Get(path, linkLimiter, authHandler.LinkInfo)
		api.Post(path, linkLimiter, authHandler.AcceptLink)
	}

	// Ingest routes are registered before the JWT group and isolated by prefix.
	apiroutes.RegisterIngestRoutes(api, ruleEvaluator)

	// Heartbeat signals from cron jobs and scripts: the secret token in the path is the credential.
	pushHandler := handlers.NewPushHandler(scheduler)
	pushLimiter := middleware.PushRateLimiter()
	for _, path := range []string{"/push/:token", "/push/:token/fail"} {
		api.Get(path, pushLimiter, pushHandler.Receive)
		api.Post(path, pushLimiter, pushHandler.Receive)
	}

	// Agent connected-mode sync routes use their own bearer token and stay
	// outside the JWT browser session group.
	agentHandler := handlers.NewAgentHandler()
	agentHandler.SetEvaluators(ruleEvaluator, serviceEvaluator)
	api.Get("/agents/install.sh", agentHandler.InstallScript)
	api.Get("/agents/database.sh", handlers.DatabaseScript)
	api.Get("/agents/otel.sh", agentHandler.OTelScript)
	api.Get("/collector/install.sh", handlers.CollectorInstallScript)
	api.Get("/collector/install.ps1", handlers.CollectorInstallPowerShell)
	api.Get("/collector/versions.sh", handlers.CollectorVersionsScript)
	api.Get("/collector/versions.ps1", handlers.CollectorVersionsPowerShell)
	api.Get("/collector/pm2.js", handlers.CollectorPM2Script)
	api.Post("/agents/join", middleware.AgentJoinRateLimiter(), agentHandler.Join)
	api.Post("/agents/enroll", agentHandler.Enroll)
	api.Post("/agents/:agentId/services", agentHandler.SyncServices)
	api.Post("/agents/:agentId/events", agentHandler.SyncEvents)
	api.Post("/agents/:agentId/metrics", agentHandler.SyncMetrics)
	api.Post("/agents/:agentId/instrumentation-runs/:runId/report", agentHandler.ReportInstrumentationRun)

	// JWT-protected management routes. RoleGuard is the only place roles are enforced:
	// viewers get reads only, minus the short exception list in middleware/jwtauth.go.
	local := api.Group("", middleware.JWTAuth(), middleware.RoleGuard("/api/v1"), handlers.AuditWrites())
	local.Post("/agents/:agentId/instrumentation-runs", agentHandler.CreateInstrumentationRun)
	local.Get("/agents/:agentId/instrumentation-runs/:runId", agentHandler.GetInstrumentationRun)

	// Auth endpoints — protected
	local.Get("/auth/verify", authHandler.Verify)
	local.Get("/auth/me", authHandler.Me)
	local.Post("/auth/reset", authHandler.Reset)
	local.Post("/auth/password", authHandler.ChangePassword)

	// Team accounts (admin-only through RoleGuard)
	usersHandler := handlers.NewUsersHandler()
	local.Get("/users", usersHandler.List)
	local.Post("/users", usersHandler.Invite)
	local.Put("/users/:id/role", usersHandler.SetRole)
	local.Post("/users/:id/disable", usersHandler.Disable)
	local.Post("/users/:id/enable", usersHandler.Enable)
	local.Post("/users/:id/link", usersHandler.Link)
	local.Delete("/users/:id", usersHandler.Delete)

	// API tokens for scripts and CI (admin JWT only through RoleGuard; tokens never reach these)
	apiTokensHandler := handlers.NewAPITokensHandler()
	local.Get("/api-tokens", apiTokensHandler.List)
	local.Post("/api-tokens", apiTokensHandler.Create)
	local.Put("/api-tokens/:id", apiTokensHandler.Rename)
	local.Delete("/api-tokens/:id", apiTokensHandler.Revoke)

	// Independent HTTP/TCP uptime monitors are managed locally; Agent-synced
	// services remain on their separate Agent routes.
	serviceHandler := handlers.NewServiceHandler(scheduler)
	local.Get("/services", serviceHandler.GetAll)
	local.Post("/services", serviceHandler.Create)
	local.Get("/services/:id", serviceHandler.GetByID)
	local.Put("/services/:id", serviceHandler.Update)
	local.Delete("/services/:id", serviceHandler.Delete)
	local.Post("/services/:id/push-token", serviceHandler.RegeneratePushToken)
	serverHandler := handlers.NewServerHandler(scheduler)
	// Same-host suggestion dismissals (ADR 0012). Registered before /servers/:id.
	local.Get("/same-host-dismissals", serverHandler.SameHostDismissals)
	local.Post("/same-host-dismissals", serverHandler.DismissSameHost)
	local.Get("/servers", serverHandler.GetAll)
	local.Post("/servers", serverHandler.Create)
	local.Get("/servers/:id", serverHandler.GetByID)
	local.Put("/servers/:id", serverHandler.Update)
	local.Delete("/servers/:id", serverHandler.Delete)
	local.Post("/servers/:id/merge", serverHandler.Merge)
	traffic := handlers.NewServerTrafficHandler()
	local.Get("/servers/:id/logs", handlers.CheckWindow, traffic.RequireServer, traffic.GetLogs)
	local.Get("/servers/:id/log-histogram", handlers.CheckWindow, traffic.RequireServer, traffic.GetLogHistogram)
	local.Get("/servers/:id/log-patterns", handlers.CheckWindow, traffic.RequireServer, traffic.GetLogPatterns)
	local.Get("/servers/:id/requests", handlers.CheckWindow, traffic.RequireServer, traffic.GetRequests)
	local.Get("/servers/:id/request-stats", handlers.CheckWindow, traffic.RequireServer, traffic.GetRequestStats)
	local.Get("/servers/:id/request-overview", handlers.CheckWindow, traffic.RequireServer, traffic.GetRequestOverview)
	local.Get("/servers/:id/request-status-summary", handlers.CheckWindow, traffic.RequireServer, traffic.GetRequestStatusSummary)
	local.Get("/servers/:id/request-endpoints", handlers.CheckWindow, traffic.RequireServer, traffic.GetRequestEndpoints)
	local.Get("/servers/:id/request-errors", handlers.CheckWindow, traffic.RequireServer, traffic.GetRequestErrors)
	databaseHandler := handlers.NewDatabaseHandler()
	local.Get("/databases", databaseHandler.List)
	local.Post("/databases", databaseHandler.Create)
	local.Get("/databases/found", databaseHandler.Found)
	local.Get("/databases/:id", databaseHandler.Get)
	local.Put("/databases/:id", databaseHandler.Update)
	local.Delete("/databases/:id", databaseHandler.Delete)
	local.Get("/databases/:id/trends", handlers.CheckWindow, databaseHandler.Trends)
	local.Get("/databases/:id/queries", handlers.CheckWindow, databaseHandler.Queries)
	local.Get("/databases/:id/queries/:query", handlers.CheckWindow, databaseHandler.Query)
	local.Get("/databases/:id/blocks", handlers.CheckWindow, databaseHandler.Blocks)
	observedServiceHandler := handlers.NewObservedServiceHandler()
	local.Get("/observed-services", observedServiceHandler.GetAll)
	local.Post("/observed-services", observedServiceHandler.Create)
	local.Get("/observed-services/metric-catalog", observedServiceHandler.GetMetricCatalog)
	local.Get("/observed-services/request-counts", observedServiceHandler.GetRequestCounts)
	local.Get("/observed-services/:id", observedServiceHandler.GetByID)
	local.Get("/observed-services/:id/setup-status", observedServiceHandler.SetupStatus)
	local.Put("/observed-services/:id", observedServiceHandler.Update)
	local.Delete("/observed-services/:id", observedServiceHandler.Delete)
	local.Post("/observed-services/:id/rotate-key", observedServiceHandler.RotateKey)
	local.Post("/observed-services/:id/revoke-key", observedServiceHandler.RevokeKey)
	local.Get("/observed-services/:id/logs", handlers.CheckWindow, observedServiceHandler.GetLogs)
	local.Get("/observed-services/:id/log-histogram", handlers.CheckWindow, observedServiceHandler.GetLogHistogram)
	local.Get("/observed-services/:id/log-patterns", handlers.CheckWindow, observedServiceHandler.GetLogPatterns)
	local.Get("/observed-services/:id/log-filter", observedServiceHandler.GetLogFilter)
	local.Put("/observed-services/:id/log-filter", observedServiceHandler.SetLogFilter)
	local.Get("/observed-services/:id/otel-metrics/health", observedServiceHandler.GetMetricHealth)
	local.Get("/observed-services/:id/otel-metrics", observedServiceHandler.GetOtelMetricNames)
	local.Get("/observed-services/:id/otel-metrics/points", handlers.CheckWindow, observedServiceHandler.GetOtelMetricPoints)
	local.Get("/observed-services/:id/otel-metrics/query", handlers.CheckWindow, observedServiceHandler.QueryOtelMetric)
	local.Get("/observed-services/:id/otel-metrics/quantiles", handlers.CheckWindow, observedServiceHandler.GetOtelMetricQuantiles)
	local.Get("/observed-services/:id/traces", handlers.CheckWindow, observedServiceHandler.GetTraces)
	local.Get("/observed-services/:id/requests", handlers.CheckWindow, observedServiceHandler.GetRequests)
	local.Get("/observed-services/:id/request-stats", handlers.CheckWindow, observedServiceHandler.GetRequestStats)
	local.Get("/observed-services/:id/request-overview", handlers.CheckWindow, observedServiceHandler.GetRequestOverview)
	local.Get("/observed-services/:id/request-status-summary", handlers.CheckWindow, observedServiceHandler.GetRequestStatusSummary)
	local.Get("/observed-services/:id/request-endpoints", handlers.CheckWindow, observedServiceHandler.GetRequestEndpoints)
	local.Get("/observed-services/:id/request-errors", handlers.CheckWindow, observedServiceHandler.GetRequestErrors)
	local.Get("/observed-services/:id/api-exclusions", observedServiceHandler.GetApiExclusions)
	local.Put("/observed-services/:id/api-exclusions", observedServiceHandler.SetApiExclusions)
	apiRequestsHandler := handlers.NewApiRequestsHandler()
	local.Get("/services/:id/api-requests", handlers.CheckWindow, apiRequestsHandler.List)
	local.Get("/services/:id/api-requests/:reqId", apiRequestsHandler.GetByID)

	// Metric endpoints
	metricHandler := handlers.NewMetricHandler()
	local.Get("/services/:id/metrics", metricHandler.GetByServiceID)
	local.Get("/services/:id/metrics/summary", handlers.CheckWindow, metricHandler.GetSummary)
	local.Get("/services/:id/metrics/history", handlers.CheckWindow, metricHandler.GetHistory)
	local.Get("/services/:id/metrics/response-history", handlers.CheckWindow, metricHandler.GetResponseHistory)
	local.Get("/services/:id/uptime", metricHandler.GetUptime)
	local.Get("/metrics/history", handlers.CheckWindow, metricHandler.GetHistoryBatch)
	local.Get("/metrics/recent", metricHandler.GetRecentChecks)
	local.Get("/metrics/failures", metricHandler.GetAllFailures)
	local.Get("/metrics/uptime-summary", metricHandler.GetUptimeSummaryAll)
	local.Get("/metrics/kpi", metricHandler.GetKpiSummary)

	// Log endpoints
	logHandler := handlers.NewLogHandler()
	local.Get("/logs", handlers.CheckWindow, logHandler.GetAll)
	local.Get("/logs/summary", handlers.CheckWindow, logHandler.GetSummary)
	local.Get("/logs/patterns", handlers.CheckWindow, logHandler.GetPatterns)
	local.Get("/services/:id/logs", handlers.CheckWindow, logHandler.GetByServiceID)

	// Trace correlation
	tracesHandler := handlers.NewTracesHandler()
	local.Get("/traces/:traceId", tracesHandler.GetByTraceID)

	// Audit log (admin sign-in only, never an API token)
	auditHandler := handlers.NewAuditHandler()
	local.Get("/audit", auditHandler.GetAll)
	local.Get("/audit/export", auditHandler.Export)

	// Dashboard endpoints
	dashboardHandler := handlers.NewDashboardHandler()
	local.Get("/dashboard/timeline", dashboardHandler.GetTimeline)

	// Incidents
	incidentHandler := handlers.NewIncidentHandler()
	local.Get("/incidents", incidentHandler.GetAll)
	local.Get("/incidents/timeline", handlers.CheckWindow, incidentHandler.GetTimeline)
	// Acknowledgement: viewers may do it too (RoleGuard's viewer write exceptions).
	incidentHandler.SetEvaluator(serviceEvaluator)
	local.Get("/incidents/:id", incidentHandler.Get)
	local.Get("/incidents/:id/timeline", incidentHandler.Timeline)
	local.Get("/incidents/:id/compare", incidentHandler.Compare)
	local.Post("/incidents/:id/ack", incidentHandler.Ack)
	local.Delete("/incidents/:id/ack", incidentHandler.Unack)
	local.Get("/services/:id/incidents", handlers.CheckWindow, incidentHandler.GetByService)
	local.Get("/services/:id/failures", handlers.CheckWindow, incidentHandler.GetIsolatedFailures)

	// Maintenance windows (환경 설정 › 점검 시간)
	maintenanceHandler := handlers.NewMaintenanceHandler()
	local.Get("/maintenance-windows", maintenanceHandler.List)
	local.Post("/maintenance-windows", maintenanceHandler.Create)
	local.Put("/maintenance-windows/:id", maintenanceHandler.Update)
	local.Post("/maintenance-windows/:id/end", maintenanceHandler.End)
	local.Delete("/maintenance-windows/:id", maintenanceHandler.Delete)
	local.Get("/services/:id/maintenance", handlers.CheckWindow, maintenanceHandler.ForMonitor)

	// 버전: what the servers, containers and apps use, and the entries added by hand
	versionHandler := handlers.NewVersionHandler()
	local.Get("/versions", versionHandler.List)
	local.Post("/versions", versionHandler.Create)
	local.Put("/versions/:id", versionHandler.Update)
	local.Delete("/versions/:id", versionHandler.Delete)

	// Host endpoints (read-only — write paths removed in agent-only architecture)
	hostHandler := handlers.NewHostHandler()
	local.Get("/hosts/summary", hostHandler.GetSummary)
	local.Get("/hosts", hostHandler.GetAll)
	local.Get("/hosts/:hostId", hostHandler.GetByID)

	// Host-scoped system resource monitoring
	systemHandler := handlers.NewSystemHandler(collectorMgr)
	local.Get("/hosts/:hostId/system/info", systemHandler.GetInfo)
	local.Get("/hosts/:hostId/system/metrics", handlers.CheckWindow, systemHandler.GetMetricsHistory)
	local.Get("/hosts/:hostId/system/processes", systemHandler.GetProcesses)

	// Agent and standard OpenTelemetry Collector infrastructure resources.
	infrastructureHandler := handlers.NewInfrastructureResourceHandler()
	local.Get("/infrastructure-resources", infrastructureHandler.GetAll)
	local.Post("/infrastructure-resources", infrastructureHandler.Create)
	local.Get("/infrastructure-resources/:id", infrastructureHandler.GetByID)
	local.Get("/infrastructure-resources/:id/setup-status", infrastructureHandler.SetupStatus)
	local.Put("/infrastructure-resources/:id", infrastructureHandler.Update)
	local.Post("/infrastructure-resources/:id/rotate-key", infrastructureHandler.RotateKey)
	local.Post("/infrastructure-resources/:id/revoke-key", infrastructureHandler.RevokeKey)
	local.Delete("/infrastructure-resources/:id", infrastructureHandler.Delete)

	// Notifications
	notificationHandler := handlers.NewNotificationHandler()
	local.Get("/notifications", notificationHandler.GetAll)
	local.Get("/notifications/health", notificationHandler.GetHealth)
	local.Post("/notifications", notificationHandler.Create)
	local.Post("/notifications/test", notificationHandler.TestConfig)
	local.Put("/notifications/:id", notificationHandler.Update)
	local.Post("/notifications/:id/test", notificationHandler.Test)
	local.Post("/notifications/:id/toggle", notificationHandler.Toggle)
	local.Delete("/notifications/:id", notificationHandler.Delete)

	// Alert Rules
	alertRuleHandler := handlers.NewAlertRuleHandler()
	local.Get("/alert-rules", alertRuleHandler.GetAll)
	local.Get("/alert-rules/:id", alertRuleHandler.GetByID)
	local.Post("/alert-rules", alertRuleHandler.Create)
	local.Put("/alert-rules/:id", alertRuleHandler.Update)
	local.Delete("/alert-rules/:id", alertRuleHandler.Delete)
	local.Post("/alert-rules/:id/toggle", alertRuleHandler.Toggle)

	// Settings
	settingsHandler := handlers.NewSettingsHandler()
	local.Get("/settings", settingsHandler.Get)
	local.Get("/settings/connection", settingsHandler.Connection)
	local.Put("/settings", settingsHandler.Update)

	// Agent connected-mode read + management APIs (JWT-protected)
	local.Post("/agents", agentHandler.Create)
	local.Delete("/agents/:agentId", agentHandler.Delete)
	local.Get("/agents", agentHandler.GetAll)
	// /agents/services/all must be registered before /:agentId routes to avoid param shadowing
	local.Get("/agents/services/all", agentHandler.GetAllServicesFlat)
	local.Get("/agents/:agentId/key", agentHandler.GetKey)
	local.Post("/agents/:agentId/rotate-key", agentHandler.RotateKey)
	local.Post("/agents/:agentId/join-code", agentHandler.IssueJoinCode)
	local.Get("/agents/:agentId/services", agentHandler.GetServices)
	local.Get("/agents/:agentId/setup-status", agentHandler.SetupStatus)
	local.Put("/agents/:agentId/profile", agentHandler.UpdateProfile)
	local.Delete("/agents/:agentId/services/:key", agentHandler.DeleteService)
	local.Get("/agents/:agentId/events", agentHandler.GetEvents)
	local.Get("/agents/:agentId/deploys", handlers.CheckWindow, agentHandler.GetDeploys)
	local.Get("/agents/:agentId/request-stats", handlers.CheckWindow, agentHandler.GetAgentRequestStats)
	local.Get("/agents/:agentId/request-status-summary", handlers.CheckWindow, agentHandler.GetAgentRequestStatusSummary)
	local.Get("/agents/:agentId/uptime", agentHandler.GetAgentUptime)
	local.Get("/agents/:agentId/incidents", handlers.CheckWindow, agentHandler.GetAgentIncidents)
	local.Get("/agents/:agentId/metric-containers", agentHandler.GetMetricContainers)
	local.Get("/agents/:agentId/container-usage", handlers.CheckWindow, agentHandler.GetContainerUsage)
	local.Get("/agents/:agentId/services/:key/usage", handlers.CheckWindow, agentHandler.GetServiceUsage)
	local.Get("/agents/:agentId/services/:key/history", handlers.CheckWindow, agentHandler.GetServiceHistory)
	local.Get("/agents/:agentId/services/:key/response-history", handlers.CheckWindow, agentHandler.GetServiceResponseHistory)
	local.Get("/agents/:agentId/services/:key/uptime", agentHandler.GetServiceUptime)
	local.Get("/agents/:agentId/services/:key/events", agentHandler.GetServiceKeyEvents)
	local.Get("/agents/:agentId/services/:key/logs", handlers.CheckWindow, agentHandler.GetServiceLogs)
	local.Get("/agents/:agentId/services/:key/log-histogram", handlers.CheckWindow, agentHandler.GetServiceLogHistogram)
	local.Get("/agents/:agentId/services/:key/log-patterns", handlers.CheckWindow, agentHandler.GetServiceLogPatterns)
	local.Get("/agents/:agentId/services/:key/log-filter", agentHandler.GetServiceLogFilter)
	local.Put("/agents/:agentId/services/:key/log-filter", agentHandler.SetServiceLogFilter)
	local.Get("/agents/:agentId/services/:key/requests", handlers.CheckWindow, agentHandler.GetServiceRequests)
	local.Get("/agents/:agentId/services/:key/request-stats", handlers.CheckWindow, agentHandler.GetServiceRequestStats)
	local.Get("/agents/:agentId/services/:key/request-overview", handlers.CheckWindow, agentHandler.GetServiceRequestOverview)
	local.Get("/agents/:agentId/services/:key/request-status-summary", handlers.CheckWindow, agentHandler.GetServiceRequestStatusSummary)
	local.Get("/agents/:agentId/services/:key/request-endpoints", handlers.CheckWindow, agentHandler.GetServiceRequestEndpoints)
	local.Get("/agents/:agentId/services/:key/request-errors", handlers.CheckWindow, agentHandler.GetServiceRequestErrors)
	local.Get("/agents/:agentId/services/:key/otel-metrics/health", agentHandler.GetServiceMetricHealth)
	local.Get("/agents/:agentId/services/:key/otel-metrics", agentHandler.GetServiceOtelMetricNames)
	local.Get("/agents/:agentId/services/:key/otel-metrics/points", handlers.CheckWindow, agentHandler.GetServiceOtelMetricPoints)
	local.Get("/agents/:agentId/services/:key/otel-metrics/query", handlers.CheckWindow, agentHandler.QueryServiceOtelMetric)
	local.Get("/agents/:agentId/services/:key/otel-metrics/quantiles", handlers.CheckWindow, agentHandler.GetServiceOtelMetricQuantiles)
	local.Get("/agents/:agentId/services/:key/traces", handlers.CheckWindow, agentHandler.GetServiceTraces)

	// Notification History
	notificationHistoryHandler := handlers.NewNotificationHistoryHandler()
	local.Get("/notification-history", notificationHistoryHandler.GetAll)
	local.Get("/notification-history/stats", notificationHistoryHandler.GetStats)
	local.Get("/notification-history/:id", notificationHistoryHandler.GetByID)
	local.Delete("/notification-history/cleanup", notificationHistoryHandler.Cleanup)

	// An unknown API path is a 404, not the app's HTML shell below.
	api.All("/*", func(c *fiber.Ctx) error {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"success": false, "error": fiber.Map{"code": handlers.ErrCodeNotFound, "message": "not found"}})
	})
	// Public status pages and their badges were removed (migrateV76). Old shared links and README
	// badges get a plain 404 instead of the app shell.
	app.All("/status/*", func(c *fiber.Ctx) error { return c.SendStatus(fiber.StatusNotFound) })

	// Serve static files for frontend (SPA fallback)
	app.Use("/", filesystem.New(filesystem.Config{
		Root:         http.Dir("./web"),
		Browse:       false,
		Index:        "index.html",
		NotFoundFile: "index.html",
	}))
}
