package middleware

import (
	"errors"
	"strings"

	"github.com/aiturn/everyup/internal/clientip"
	"github.com/aiturn/everyup/internal/crypto"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/directtelemetry"
	"github.com/aiturn/everyup/internal/infrastructure"
	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/rejection"
	"github.com/gofiber/fiber/v2"
)

// IngestPrincipal identifies the sender of an OTLP payload. A request is
// authenticated by a single project key, which resolves to EITHER a connected
// agent (the unified path — one key for health, infra, logs and traces) or a
// legacy log-only service created before the agent-only architecture.
type IngestPrincipal struct {
	AgentID                  string            // non-empty for connected-agent (project) keys
	ServiceID                string            // non-empty for legacy log-service keys
	Name                     string            // fallback service name (agent or service name)
	Direct                   bool              // true when one credential is bound to one Observed Service
	InfrastructureResourceID string            // standard OTel Collector hostmetrics target
	ApiExcludePaths          []string          // direct and legacy services
	LogLevelFilter           []models.LogLevel // legacy services only; agents filter per-service at ingest
}

// ResolveServiceName prevents a direct credential from creating additional
// targets through a payload-controlled service.name. Agent and legacy keys keep
// their historical multi-service/fallback behaviour.
func (p *IngestPrincipal) ResolveServiceName(resourceName string) string {
	if p.Direct || resourceName == "" {
		return p.Name
	}
	return resourceName
}

// Reject remembers why this sender's data was refused, for the connection screens. Only direct apps
// and OpenTelemetry Collector resources have such a screen; the key itself is never kept.
func (p *IngestPrincipal) Reject(signal models.TelemetrySignal, reason rejection.Reason) {
	switch {
	case p.Direct:
		rejection.Record(directtelemetry.Owner(p.ServiceID), string(signal), reason)
	case p.InfrastructureResourceID != "":
		rejection.Record(infrastructure.Owner(p.InfrastructureResourceID), infrastructureSignal(signal), reason)
	}
}

// Accept clears that refusal once data of the signal was taken in.
func (p *IngestPrincipal) Accept(signal models.TelemetrySignal) {
	switch {
	case p.Direct:
		rejection.Clear(directtelemetry.Owner(p.ServiceID), string(signal))
	case p.InfrastructureResourceID != "":
		rejection.Clear(infrastructure.Owner(p.InfrastructureResourceID), infrastructureSignal(signal))
	}
}

// Host metrics are one signal of their own on the connection screens, as in signal_receipts.
func infrastructureSignal(signal models.TelemetrySignal) string {
	if signal == models.TelemetrySignalMetrics {
		return "infrastructure"
	}
	return string(signal)
}

// otlpRefusal is an authentication failure: the answer to the sender, and the reason to remember.
type otlpRefusal struct {
	status        int
	code, message string
	reason        rejection.Reason // "" when it says nothing about the sender (our own failure)
}

var otlpAuthFailed = &otlpRefusal{status: 503, code: "INTERNAL_ERROR", message: "Failed to validate API key"}

type otlpAuthenticator struct {
	agents         *database.AgentRepository
	services       *database.ServiceRepository
	direct         *directtelemetry.Manager
	infrastructure *infrastructure.Manager
}

func newOTLPAuthenticator() *otlpAuthenticator {
	return &otlpAuthenticator{
		agents:         database.NewAgentRepository(),
		services:       database.NewServiceRepository(),
		direct:         directtelemetry.NewManager(),
		infrastructure: infrastructure.NewManager(),
	}
}

// resolve finds the owner of a key. A refusal with a principal is about that known target; without
// one the sender is unknown.
func (a *otlpAuthenticator) resolve(apiKey string, signal models.TelemetrySignal) (*IngestPrincipal, *otlpRefusal) {
	hash := crypto.HashApiKey(apiKey)

	// 1. Connected-agent (project) key — the unified path.
	// ponytail: per-request DB lookup; agents are few and api_key_hash is uniquely
	// indexed. Add a cache like apiKeyCache if OTLP volume ever makes this hot.
	agent, found, err := a.agents.FindAgentByKeyHash(hash)
	if err != nil {
		return nil, otlpAuthFailed
	}
	if found {
		return &IngestPrincipal{AgentID: agent.ID, Name: agent.Name}, nil
	}

	// 2. Direct Observed Service key with per-signal authorization.
	service, err := a.direct.AuthorizeHash(hash, signal)
	if service != nil {
		principal := &IngestPrincipal{
			ServiceID:       service.ID,
			Name:            service.Name,
			Direct:          true,
			ApiExcludePaths: service.ApiExcludePaths,
			LogLevelFilter:  service.LogLevelFilter,
		}
		switch {
		case errors.Is(err, directtelemetry.ErrInactive):
			return principal, &otlpRefusal{403, "FORBIDDEN", "Direct telemetry connection is inactive", rejection.ReasonInactive}
		case errors.Is(err, directtelemetry.ErrKeyReissued):
			// 503 and not 401: a Collector drops what is refused for good, but keeps on its server what it
			// can retry. The new install command replaces only the key, and those lines arrive then.
			return principal, &otlpRefusal{503, "API_KEY_REISSUED", "The API key was reissued. Run the new install command.", rejection.ReasonReissuedKey}
		case errors.Is(err, directtelemetry.ErrSignalDenied):
			return principal, &otlpRefusal{403, "FORBIDDEN", "API key is not allowed for this telemetry signal", rejection.ReasonSignalOff}
		}
		return principal, nil
	}
	if err != nil {
		return nil, otlpAuthFailed
	}

	// 3. Standard OpenTelemetry Collector hostmetrics credential. It is
	// deliberately metrics-only and projects into the shared infrastructure
	// resource history instead of the application metrics store.
	resource, err := a.infrastructure.AuthorizeHash(hash, signal)
	if resource != nil {
		principal := &IngestPrincipal{InfrastructureResourceID: resource.ID, Name: resource.Name}
		switch {
		case errors.Is(err, infrastructure.ErrInactive):
			return principal, &otlpRefusal{403, "FORBIDDEN", "Infrastructure collector connection is inactive", rejection.ReasonInactive}
		case errors.Is(err, infrastructure.ErrSignalDenied):
			return principal, &otlpRefusal{403, "FORBIDDEN", "Infrastructure collector key only accepts metrics", rejection.ReasonMetricsOnly}
		}
		return principal, nil
	}
	if err != nil {
		return nil, otlpAuthFailed
	}

	// 4. Legacy log-service key.
	legacy, err := a.services.GetByApiKeyHash(hash)
	if err != nil {
		return nil, otlpAuthFailed
	}
	if legacy == nil {
		return nil, &otlpRefusal{401, "UNAUTHORIZED", "Invalid API key", rejection.ReasonInvalidKey}
	}
	if legacy.Type != models.ServiceTypeLog {
		return nil, &otlpRefusal{status: 403, code: "FORBIDDEN", message: "API key is not allowed for telemetry ingestion"}
	}
	if !legacy.IsActive {
		return nil, &otlpRefusal{status: 403, code: "FORBIDDEN", message: "Service is inactive"}
	}
	return &IngestPrincipal{
		ServiceID:       legacy.ID,
		Name:            legacy.Name,
		ApiExcludePaths: legacy.ApiExcludePaths,
		LogLevelFilter:  legacy.LogLevelFilter,
	}, nil
}

// OTLPAuth authenticates OTLP ingest with the project API key. It accepts the
// connected-agent key (agents table, evup_svc_) first — the primary path — and
// falls back to a legacy log-service key (services table, everyup_) so existing
// deployments keep working. The resolved IngestPrincipal is stored in Locals.
func OTLPAuth(signal models.TelemetrySignal) fiber.Handler {
	auth := newOTLPAuthenticator()

	return func(c *fiber.Ctx) error {
		apiKey, ok := extractAPIKey(c)
		if !ok || apiKey == "" {
			rejection.RecordUnidentified(clientip.Of(c), rejection.ReasonMissingKey)
			return otlpAuthError(c, 401, "UNAUTHORIZED",
				"Missing API key. Expected: Authorization: Bearer <api_key> or X-API-Key: <api_key>")
		}
		principal, refusal := auth.resolve(apiKey, signal)
		if refusal != nil {
			if refusal.reason != "" {
				if principal != nil {
					principal.Reject(signal, refusal.reason)
				} else {
					rejection.RecordUnidentified(clientip.Of(c), refusal.reason)
				}
			}
			return otlpAuthError(c, refusal.status, refusal.code, refusal.message)
		}
		c.Locals("ingestPrincipal", principal)
		return c.Next()
	}
}

// OTLPErrorHandler is the app's error handler. A body over the server's limit is refused before any
// route runs, so the refusal of an OTLP export is remembered here.
func OTLPErrorHandler(c *fiber.Ctx, err error) error {
	if errors.Is(err, fiber.ErrRequestEntityTooLarge) {
		for _, signal := range []models.TelemetrySignal{models.TelemetrySignalLogs, models.TelemetrySignalMetrics, models.TelemetrySignalTraces} {
			if c.Path() != "/api/v1/otlp/v1/"+string(signal) {
				continue
			}
			if apiKey, _ := extractAPIKey(c); apiKey != "" {
				if principal, _ := newOTLPAuthenticator().resolve(apiKey, signal); principal != nil {
					principal.Reject(signal, rejection.ReasonTooLarge)
				}
			}
		}
	}
	return fiber.DefaultErrorHandler(c, err)
}

func extractAPIKey(c *fiber.Ctx) (string, bool) {
	if auth := c.Get("Authorization"); auth != "" {
		parts := strings.SplitN(auth, " ", 2)
		if len(parts) != 2 || strings.ToLower(parts[0]) != "bearer" {
			return "", true
		}
		return strings.TrimSpace(parts[1]), true
	}
	if apiKey := strings.TrimSpace(c.Get("X-API-Key")); apiKey != "" {
		return apiKey, true
	}
	return "", false
}

func otlpAuthError(c *fiber.Ctx, status int, code, message string) error {
	return c.Status(status).JSON(fiber.Map{
		"success": false,
		"error":   fiber.Map{"code": code, "message": message},
	})
}
