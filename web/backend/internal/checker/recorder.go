package checker

import (
	"fmt"
	"log"
	"time"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// FailureThreshold is how many failures in a row open an incident. A push monitor's miss already
// waited out its grace period, and its interval can be a day, so one is enough.
func FailureThreshold(service *models.Service) int {
	if service.Type == models.ServiceTypePush {
		return 1
	}
	if cfg := config.Get(); cfg != nil && cfg.Alerts.ConsecutiveFailures > 0 {
		return cfg.Alerts.ConsecutiveFailures
	}
	return 3
}

// handleFailure increments the failure counter and creates an incident + log entry
// once the consecutive-failure threshold is reached.
func (s *Scheduler) handleFailure(serviceID, errorMessage string, threshold int) {
	s.mu.Lock()
	s.failureCounts[serviceID]++
	count := s.failureCounts[serviceID]
	s.mu.Unlock()

	// Create incident after consecutive failures
	if count == threshold {
		incident := &models.Incident{
			ServiceID: serviceID,
			Type:      models.IncidentTypeDown,
			Message:   errorMessage,
			StartedAt: time.Now(),
		}
		if err := s.incidentRepo.Create(incident); err != nil {
			log.Printf("Failed to create incident for %s: %v", serviceID, err)
		}

		// Log error
		logEntry := &models.Log{
			ServiceID: serviceID,
			Level:     models.LogLevelError,
			Message:   fmt.Sprintf("Service down: %s", errorMessage),
			CreatedAt: time.Now(),
		}
		s.logRepo.Create(logEntry)

		// Broadcast incident
		if s.broadcast != nil {
			s.broadcast(map[string]interface{}{
				"type": "incident",
				"data": incident,
			})
		}

		log.Printf("Incident created for service %s: %s", serviceID, errorMessage)
	}
}

// handleRecovery resets the failure counter and resolves any open incident.
func (s *Scheduler) handleRecovery(serviceID string, threshold int) {
	s.mu.Lock()
	previousCount := s.failureCounts[serviceID]
	s.failureCounts[serviceID] = 0
	s.mu.Unlock()

	// Resolve incident if there was one
	if previousCount >= threshold {
		if err := s.incidentRepo.Resolve(serviceID); err != nil {
			log.Printf("Failed to resolve incident for %s: %v", serviceID, err)
		}

		// Log recovery
		logEntry := &models.Log{
			ServiceID: serviceID,
			Level:     models.LogLevelInfo,
			Message:   "Service recovered",
			CreatedAt: time.Now(),
		}
		s.logRepo.Create(logEntry)

		log.Printf("Service %s recovered", serviceID)
	}
}

// cleanup removes old metrics, logs, system metrics, and api_requests based on retention settings.
// Runs daily at midnight via the cron scheduler.
func (s *Scheduler) cleanup() {
	cfg := config.Get()
	if cfg == nil {
		return
	}

	// Delete old metrics
	metricRetention := config.GetRetentionDuration(cfg.Retention.Metrics)
	if deleted, err := s.metricRepo.DeleteOld(metricRetention); err == nil {
		log.Printf("Cleaned up %d old metrics", deleted)
	}

	// Delete old logs
	logRetention := config.GetRetentionDuration(cfg.Retention.Logs)
	if deleted, err := s.logRepo.DeleteOld(logRetention); err == nil {
		log.Printf("Cleaned up %d old logs", deleted)
	}

	// Delete old system metrics
	if cfg.Retention.SystemMetrics != "" {
		sysRetention := config.GetRetentionDuration(cfg.Retention.SystemMetrics)
		sysRepo := database.NewSystemMetricRepository()
		if deleted, err := sysRepo.DeleteOld(sysRetention); err == nil {
			log.Printf("Cleaned up %d old system metrics", deleted)
		}
	}

	// Delete old api_requests (default: 14 days)
	days := cfg.Retention.ApiRequestsDays
	if days <= 0 {
		days = 14
	}
	cutoff := time.Now().Add(-time.Duration(days) * 24 * time.Hour)
	apiRepo := database.NewApiRequestRepository()
	if deleted, err := apiRepo.DeleteOlderThan(cutoff); err == nil {
		log.Printf("Cleaned up %d old api_requests (cutoff: %d days)", deleted, days)
	} else {
		log.Printf("Failed to clean up api_requests: %v", err)
	}

	// Spans and the bodies captured inside them age out separately: a short
	// body window should not cost trace history (default: 7 days each).
	spanRepo := database.NewSpanRepository()
	spanDays := cfg.Retention.SpansDays
	if spanDays <= 0 {
		spanDays = 7
	}
	spanCutoff := time.Now().Add(-time.Duration(spanDays) * 24 * time.Hour)
	if deleted, err := spanRepo.DeleteOlderThan(spanCutoff); err == nil {
		log.Printf("Cleaned up %d old spans (cutoff: %d days)", deleted, spanDays)
	} else {
		log.Printf("Failed to clean up spans: %v", err)
	}

	bodyDays := cfg.Retention.BodyCaptureDays
	if bodyDays <= 0 {
		bodyDays = 7
	}
	bodyCutoff := time.Now().Add(-time.Duration(bodyDays) * 24 * time.Hour)
	if stripped, err := spanRepo.StripBodyCaptures(bodyCutoff); err == nil {
		log.Printf("Stripped captured bodies from %d spans (cutoff: %d days)", stripped, bodyDays)
	} else {
		log.Printf("Failed to strip captured bodies: %v", err)
	}

	// Tokens that expired since the last run get their one "expired" row.
	if err := database.NewAPITokenRepository().RecordExpired(time.Now()); err != nil {
		log.Printf("Failed to record expired API tokens: %v", err)
	}

	// Delete old audit events (default: 90 days). Nothing else deletes them.
	auditDays := cfg.Retention.AuditDays
	if auditDays <= 0 {
		auditDays = 90
	}
	auditRepo := database.NewAuditRepository()
	if deleted, err := auditRepo.DeleteOlderThan(time.Now().Add(-time.Duration(auditDays) * 24 * time.Hour)); err == nil {
		log.Printf("Cleaned up %d old audit events (cutoff: %d days)", deleted, auditDays)
	} else {
		log.Printf("Failed to clean up audit events: %v", err)
	}

	// Delete old OTLP metric points (default: 7 days — raw points, high volume).
	otelMetricDays := cfg.Retention.OtelMetricsDays
	if otelMetricDays <= 0 {
		otelMetricDays = 7
	}
	otelMetricCutoff := time.Now().Add(-time.Duration(otelMetricDays) * 24 * time.Hour)
	otelMetricRepo := database.NewOtelMetricRepository()
	if deleted, err := otelMetricRepo.DeleteOlderThan(otelMetricCutoff); err == nil {
		log.Printf("Cleaned up %d old otel metrics (cutoff: %d days)", deleted, otelMetricDays)
	} else {
		log.Printf("Failed to clean up otel metrics: %v", err)
	}

	// Last, because the first run after an upgrade can take minutes.
	if deleted, err := database.NewAgentRepository().DeleteServiceHistoryBefore(time.Now().Add(-database.ServiceHistoryRetention)); err == nil {
		log.Printf("Cleaned up %d old container checks", deleted)
	} else {
		log.Printf("Failed to clean up container checks after %d: %v", deleted, err)
	}
}
