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

// handleFailure counts the failure and, from the threshold on, opens an incident with its log entry
// unless one is already open. The database says so, not the count: the count restarts at 0 with the
// process, and the threshold can change while an incident is open.
func (s *Scheduler) handleFailure(serviceID, errorMessage string, threshold int) {
	s.mu.Lock()
	s.failureCounts[serviceID]++
	count := s.failureCounts[serviceID]
	s.mu.Unlock()
	if count < threshold {
		return
	}

	opened, err := s.incidentRepo.Open(&models.Incident{
		ServiceID: serviceID,
		Type:      models.IncidentTypeDown,
		Message:   errorMessage,
		StartedAt: time.Now(),
	})
	if err != nil {
		log.Printf("Failed to create incident for %s: %v", serviceID, err)
		return
	}
	if !opened {
		return
	}
	s.logRepo.Create(&models.Log{
		ServiceID: serviceID,
		Level:     models.LogLevelError,
		Message:   fmt.Sprintf("Service down: %s", errorMessage),
		CreatedAt: time.Now(),
	})
	log.Printf("Incident created for service %s: %s", serviceID, errorMessage)
}

// handleRecovery resets the failure counter and resolves any open incident. A normal check only
// reads: it looks for an open incident and writes nothing when there is none.
func (s *Scheduler) handleRecovery(serviceID string) {
	s.mu.Lock()
	s.failureCounts[serviceID] = 0
	s.mu.Unlock()

	open, err := s.incidentRepo.OpenForService(serviceID)
	if err != nil {
		log.Printf("Failed to read the open incident of %s: %v", serviceID, err)
		return
	}
	if open == nil {
		return
	}
	if err := s.incidentRepo.Resolve(serviceID); err != nil {
		log.Printf("Failed to resolve incident for %s: %v", serviceID, err)
		return
	}
	s.logRepo.Create(&models.Log{
		ServiceID: serviceID,
		Level:     models.LogLevelInfo,
		Message:   "Service recovered",
		CreatedAt: time.Now(),
	})
	log.Printf("Service %s recovered", serviceID)
}

// cleanupSpec runs the cleanup daily at midnight in the server's zone.
const cleanupSpec = "0 0 0 * * *"

// NextCleanup is when the first cleanup after now runs, for the settings screen to say when
// shortening a retention deletes data.
func NextCleanup(now time.Time) time.Time {
	schedule, err := cronParser.Parse(cleanupSpec)
	if err != nil { // cannot happen: the spec is a constant
		return time.Time{}
	}
	return schedule.Next(now)
}

// cleanup deletes what is past its retention. Runs on cleanupSpec. A table
// that fails is logged and leaves the others; once Stop cancels ctx, the rest waits for the next run.
func (s *Scheduler) cleanup() {
	cfg := config.Get()
	if cfg == nil {
		return
	}
	report := func(what string, n int64, err error) {
		if err != nil {
			log.Printf("Failed to clean up %s after %d: %v", what, n, err)
			return
		}
		log.Printf("Cleaned up %d %s", n, what)
	}
	daysAgo := func(days, fallback int) time.Time {
		if days <= 0 {
			days = fallback
		}
		return time.Now().Add(-time.Duration(days) * 24 * time.Hour)
	}

	n, err := s.metricRepo.DeleteOld(s.ctx, config.GetRetentionDuration(cfg.Retention.Metrics))
	report("uptime checks", n, err)
	n, err = s.metricRepo.DeleteHoursBefore(time.Now().Add(-database.MetricHoursRetention))
	report("hourly uptime counts", n, err)

	n, err = s.logRepo.DeleteOld(s.ctx, config.GetRetentionDuration(cfg.Retention.Logs))
	report("logs", n, err)

	if cfg.Retention.SystemMetrics != "" {
		n, err = database.NewSystemMetricRepository().DeleteOld(s.ctx, config.GetRetentionDuration(cfg.Retention.SystemMetrics))
		report("system metrics", n, err)
	}
	n, err = database.DeleteUsageHours(s.ctx, time.Now().AddDate(0, -database.UsageHoursMonths, 0))
	report("hourly usage", n, err)

	n, err = database.NewApiRequestRepository().DeleteOlderThan(s.ctx, daysAgo(cfg.Retention.ApiRequestsDays, 14))
	report("api_requests", n, err)
	// A database's queries are looked at together with the requests that ran them.
	n, err = database.NewDBInstanceRepository().DeleteBefore(s.ctx, daysAgo(cfg.Retention.ApiRequestsDays, 14))
	report("database samples and queries", n, err)

	// Spans and the bodies captured inside them age out separately: a short
	// body window should not cost trace history.
	spanRepo := database.NewSpanRepository()
	n, err = spanRepo.DeleteOlderThan(s.ctx, daysAgo(cfg.Retention.SpansDays, 7))
	report("spans", n, err)
	n, err = spanRepo.StripBodyCaptures(s.ctx, daysAgo(cfg.Retention.BodyCaptureDays, 7))
	report("spans' captured bodies", n, err)

	// Tokens that expired since the last run get their one "expired" row.
	if err := database.NewAPITokenRepository().RecordExpired(time.Now()); err != nil {
		log.Printf("Failed to record expired API tokens: %v", err)
	}

	// Nothing else deletes audit events.
	n, err = database.NewAuditRepository().DeleteOlderThan(daysAgo(cfg.Retention.AuditDays, 90))
	report("audit events", n, err)

	n, err = database.NewOtelMetricRepository().DeleteOlderThan(s.ctx, daysAgo(cfg.Retention.OtelMetricsDays, 7))
	report("otel metrics", n, err)

	// Last, because the first run after an upgrade can take minutes.
	n, err = database.NewAgentRepository().DeleteServiceHistoryBefore(s.ctx, time.Now().Add(-database.ServiceHistoryRetention))
	report("container checks", n, err)
}
