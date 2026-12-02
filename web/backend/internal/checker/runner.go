package checker

import (
	"log"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// checkService performs an uptime check for a service and orchestrates the result:
// saves the metric, evaluates alert rules, updates incident state, and broadcasts.
func (s *Scheduler) checkService(svc *models.Service) {
	// Re-fetch from DB to ensure we have latest IsActive status
	service, err := s.serviceRepo.GetByID(svc.ID)
	if err != nil {
		log.Printf("Failed to get service %s: %v", svc.ID, err)
		return
	}
	if service == nil || !service.IsActive {
		return
	}

	var result *CheckResult

	switch service.Type {
	case models.ServiceTypeHTTP:
		result = s.httpChecker.Check(service.GetHTTPConfig())
	case models.ServiceTypeTCP:
		result = s.tcpChecker.Check(service.GetTCPConfig())
	case models.ServiceTypeICMP:
		result = s.icmpChecker.Check(service.GetTCPConfig())
	case models.ServiceTypePush:
		if result = s.missedPush(service, time.Now()); result == nil {
			return
		}
	case models.ServiceTypeLog:
		// Log services receive data via ingest API — no polling needed
		return
	default:
		log.Printf("Unknown service type: %s", service.Type)
		return
	}

	// The service was just re-read from the DB, so this writes only on change.
	if result.CertExpiresAt != nil && (service.CertExpiresAt == nil || !service.CertExpiresAt.Equal(*result.CertExpiresAt)) {
		if err := s.serviceRepo.SetCertExpiry(service.ID, *result.CertExpiresAt); err != nil {
			log.Printf("Failed to save certificate expiry for %s: %v", service.ID, err)
		}
	}

	s.record(service, result)
}

// record saves a check result and runs everything that follows it: alert rules, incident state and
// the live update.
//
// A check taken during maintenance is tagged so uptime leaves it out. It opens no incident, and when
// the window silences alerts the rules do not see it at all: their state stays as it was before the
// window, so a failure during maintenance is never alerted and no "recovered" follows for it, while an
// outage already alerted before the window still gets its recovery once the window ends.
func (s *Scheduler) record(service *models.Service, result *CheckResult) {
	metric := result.ToMetric(service.ID)
	maintenance, err := s.maintenanceRepo.ActiveFor(service.ID, service.ServerID, result.CheckedAt)
	if err != nil {
		log.Printf("Failed to read maintenance windows for %s: %v", service.ID, err)
	}
	if maintenance != nil {
		metric.MaintenanceID = maintenance.ID
	}
	if err := s.metricRepo.Create(metric); err != nil {
		log.Printf("Failed to save metric for %s: %v", service.ID, err)
	}

	threshold := FailureThreshold(service)
	// Determine status for incident handling and broadcast
	var status models.ServiceStatus
	if result.Status == models.CheckStatusSuccess {
		status = models.StatusHealthy
		s.handleRecovery(service.ID, threshold)
	} else {
		status = models.StatusUnhealthy
		if maintenance == nil {
			s.handleFailure(service.ID, result.ErrorMessage, threshold)
		}
	}

	// Evaluate endpoint alert rules after the incident is opened or resolved, so an alert sent on
	// the check that opens the outage already links to it (확인하기). The maintenance check sits
	// right before it so a window that starts between checks applies to the very next one.
	if s.serviceEvaluator != nil && (maintenance == nil || !maintenance.SuppressAlerts) {
		s.serviceEvaluator.Evaluate(service.ID, service.Name, result.StatusCode, result.ResponseTime, result.Status == models.CheckStatusSuccess, result.CertExpiresAt)
	}

	// Broadcast update
	if s.broadcast != nil {
		s.broadcast(map[string]interface{}{
			"type": "metric",
			"data": map[string]interface{}{
				"serviceId":    service.ID,
				"status":       string(status),
				"responseTime": result.ResponseTime,
				"checkedAt":    result.CheckedAt,
			},
		})
	}
}
