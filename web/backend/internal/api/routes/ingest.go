package routes

import (
	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/api/handlers"
	"github.com/aiturn/everyup/internal/api/middleware"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// RegisterIngestRoutes registers API-key authenticated ingest endpoints.
func RegisterIngestRoutes(api fiber.Router, ruleEvaluator *alerter.RuleEvaluator) {
	rateLimiter := middleware.IngestRateLimiter()
	otlpIngestHandler := handlers.NewOTLPIngestHandler(ruleEvaluator)

	api.Post("/otlp/v1/logs", rateLimiter, middleware.OTLPAuth(models.TelemetrySignalLogs), otlpIngestHandler.IngestLogs)
	api.Post("/otlp/v1/traces", rateLimiter, middleware.OTLPAuth(models.TelemetrySignalTraces), otlpIngestHandler.IngestTraces)
	api.Post("/otlp/v1/metrics", rateLimiter, middleware.OTLPAuth(models.TelemetrySignalMetrics), otlpIngestHandler.IngestMetrics)
	// A watched database. Its logs are its queries, so the key of a server's metrics may send both.
	databaseHandler := handlers.NewDatabaseHandler()
	api.Post("/otlp/databases/:id/v1/metrics", rateLimiter, middleware.OTLPAuth(models.TelemetrySignalMetrics), databaseHandler.IngestMetrics)
	api.Post("/otlp/databases/:id/v1/logs", rateLimiter, middleware.OTLPAuth(models.TelemetrySignalMetrics), databaseHandler.IngestLogs)
	// The versions of what is installed. The keys are the ones that send host metrics.
	api.Post("/inventory", rateLimiter, middleware.OTLPAuth(models.TelemetrySignalMetrics), handlers.IngestInventory)
}
