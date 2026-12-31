package alerter

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// Manager manages alert dispatching to multiple providers
type Manager struct {
	repo        *database.NotificationRepository
	historyRepo *database.NotificationHistoryRepository
	dedup       *Deduplicator
	ctx         context.Context
	cancel      context.CancelFunc
}

// NewManager creates a new alert manager
func NewManager() *Manager {
	cooldown := 5 * time.Minute
	if cfg := config.Get(); cfg != nil && cfg.Alerts.LogAlertCooldown > 0 {
		cooldown = time.Duration(cfg.Alerts.LogAlertCooldown) * time.Minute
	}

	ctx, cancel := context.WithCancel(context.Background())

	return &Manager{
		repo:        database.NewNotificationRepository(),
		historyRepo: database.NewNotificationHistoryRepository(),
		dedup:       NewDeduplicator(cooldown),
		ctx:         ctx,
		cancel:      cancel,
	}
}

// Shutdown cancels in-flight dispatch goroutines gracefully.
// Call this during application shutdown.
func (m *Manager) Shutdown() {
	m.cancel()
}

// DispatchBootNotification sends a server boot notification using the system-boot rule.
// If the rule is disabled or doesn't exist, this is a no-op.
func (m *Manager) DispatchBootNotification() {
	repo := database.NewAlertRuleRepository()
	rule, err := repo.GetByID("system-boot")
	if err != nil || rule == nil {
		log.Printf("[Manager] System boot rule not found, skipping boot notification")
		return
	}
	if !rule.IsEnabled {
		log.Printf("[Manager] System boot rule is disabled, skipping boot notification")
		return
	}

	message := rule.Message
	if message == "" {
		message = bootSentence
	}

	notification := Notification{
		RuleID:    rule.ID,
		AlertType: AlertTypeSystem,
		Severity:  "info",
		Message:   message,
		Time:      time.Now(),
	}

	if len(rule.ChannelIDs) > 0 {
		m.DispatchToChannels(notification, rule.ChannelIDs)
	} else {
		m.Dispatch(notification)
	}

	log.Printf("[Manager] Server boot notification dispatched")
}

// Dispatch sends a notification to all enabled channels
func (m *Manager) Dispatch(notification Notification) {
	if notification.AlertType == "" {
		notification.AlertType = AlertTypeUptime
	}

	notification = withServer(notification)

	channels, err := m.repo.GetEnabled()
	if err != nil {
		log.Printf("Failed to get enabled channels: %v", err)
		return
	}

	for _, ch := range channels {
		go m.sendToChannel(ch, notification)
	}
}

// DispatchLogAlertForRule sends a log alert through the channels selected by a rule. A container's log
// has an agentID and no serviceID.
func (m *Manager) DispatchLogAlertForRule(rule models.AlertRule, appID, agentID, serviceName, level, message string, metadata map[string]interface{}) {
	serviceID := appID
	if agentID != "" {
		serviceID = agentID + ":" + serviceName
	}
	fingerprint := GenerateFingerprint(rule.ID+":"+serviceID, level, message)

	if !m.admit(serviceID, fingerprint) {
		log.Printf("Suppressed (duplicate or maintenance) log rule alert for service %s [%s]", serviceName, level)
		return
	}

	if rule.Message != "" {
		message = strings.NewReplacer(
			"{service_name}", serviceName,
			"{level}", level,
			"{message}", message,
		).Replace(rule.Message)
	}

	notification := Notification{
		RuleID:      rule.ID,
		ServiceID:   serviceID,
		ServiceName: serviceName,
		Message:     message,
		Time:        time.Now(),
		AlertType:   AlertTypeLog,
		App:         appOf(appID, agentID, serviceName),
		LogLevel:    level,
		Metadata:    metadata,
		Severity:    string(rule.Severity),
	}

	m.DispatchToChannels(notification, rule.ChannelIDs)
}

// DispatchOtelMetricAlertForRule sends an OTLP-metric threshold alert through
// the rule's channels. The breach check (value vs rule.Threshold) is done at
// the call site. seriesKey identifies the attribute series so distinct series
// (e.g. per route) dedup independently.
func (m *Manager) DispatchOtelMetricAlertForRule(rule models.AlertRule, serviceID, agentID, serviceName, metricName, seriesKey string, value float64) {
	targetID := agentID
	if serviceID != "" {
		targetID = serviceID
	}
	fpKey := rule.ID + ":" + targetID + ":" + serviceName
	fingerprint := GenerateFingerprint(fpKey, metricName, seriesKey)
	if !m.admit(targetID, fingerprint) {
		log.Printf("Suppressed (duplicate or maintenance) metric alert for %s/%s [%s=%.2f]", serviceName, metricName, seriesKey, value)
		return
	}

	message, limit := otelMetricWording(rule, metricName, value)
	if rule.Message != "" {
		message = strings.NewReplacer(
			"{service_name}", serviceName,
			"{metric}", metricName,
			"{value}", fmt.Sprintf("%.2f", value),
			"{threshold}", fmt.Sprintf("%.2f", rule.Threshold),
		).Replace(rule.Message)
	}

	notification := Notification{
		RuleID:      rule.ID,
		ServiceName: serviceName,
		ServerKey:   targetID,
		Message:     message,
		Criterion:   limit,
		Time:        time.Now(),
		AlertType:   AlertTypeOtelMetric,
		App:         appOf(serviceID, agentID, serviceName),
		Metric:      metricName,
		Value:       value,
		Threshold:   rule.Threshold,
		Severity:    string(rule.Severity),
		Metadata: map[string]interface{}{
			"metricName": metricName,
			"series":     seriesKey,
			"agentId":    agentID,
			"serviceId":  serviceID,
		},
	}
	m.DispatchToChannels(notification, rule.ChannelIDs)
}

// DispatchApiRequestAlertForRule sends an API request alert through channels selected by a rule.
// statusCode is compared against rule.Threshold via rule.Operator at the call site.
func (m *Manager) DispatchApiRequestAlertForRule(rule models.AlertRule, appID, agentID, serviceName, method, path string, statusCode int, durationMs float64) {
	serviceID := agentID
	if appID != "" {
		serviceID = appID
	}
	// Per-(rule, service, status_code, method, path) dedup so identical repeated failures collapse,
	// but distinct paths/methods still alert independently. The name tells the containers of one
	// Docker Collector apart: they share its ID as serviceID.
	fpKey := rule.ID + ":" + serviceID + ":" + serviceName
	fpDetail := method + " " + path
	fingerprint := GenerateFingerprint(fpKey, fmt.Sprintf("%d", statusCode), fpDetail)

	if !m.admit(serviceID, fingerprint) {
		log.Printf("Suppressed (duplicate or maintenance) API request alert for service %s [%d %s %s]", serviceName, statusCode, method, path)
		return
	}

	message := apiRequestSentence(method, path, statusCode, durationMs)
	if rule.Message != "" {
		message = strings.NewReplacer(
			"{service_name}", serviceName,
			"{method}", method,
			"{path}", path,
			"{status}", fmt.Sprintf("%d", statusCode),
			"{duration}", fmt.Sprintf("%.0f", durationMs),
		).Replace(rule.Message)
	}

	notification := Notification{
		RuleID:      rule.ID,
		ServiceID:   serviceID,
		ServiceName: serviceName,
		Message:     message,
		Criterion:   criterion(rule),
		Time:        time.Now(),
		AlertType:   AlertTypeApiRequest,
		App:         appOf(appID, agentID, serviceName),
		Metric:      string(models.AlertMetricApiStatus),
		Value:       float64(statusCode),
		Threshold:   rule.Threshold,
		Severity:    string(rule.Severity),
		Metadata: map[string]interface{}{
			"method":     method,
			"path":       path,
			"statusCode": statusCode,
			"durationMs": durationMs,
		},
	}

	m.DispatchToChannels(notification, rule.ChannelIDs)
}

// withServer names the server the alert's target belongs to, for the title.
func withServer(n Notification) Notification {
	key := n.ServerKey
	if key == "" {
		key = n.HostID
	}
	if key == "" {
		key = n.ServiceID
	}
	if key != "" {
		n.ServerID, n.ServerName = serverOf(key)
	}
	return n
}

// DispatchToChannels sends a notification to specific channels by ID.
// If channelIDs is empty, falls back to broadcasting to all enabled channels.
func (m *Manager) DispatchToChannels(notification Notification, channelIDs []string) {
	if len(channelIDs) == 0 {
		m.Dispatch(notification)
		return
	}

	notification = withServer(notification)
	for _, chID := range channelIDs {
		ch, err := m.repo.GetByID(chID)
		if err != nil {
			log.Printf("[Manager] Failed to fetch channel %s: %v — notification skipped", chID, err)
			continue
		}
		if ch == nil || !ch.IsEnabled {
			continue
		}
		go m.sendToChannel(*ch, notification)
	}
}

// sendToChannel sends notification to a specific channel with retry.
// Uses the manager's context so retries are cancelled on application shutdown.
func (m *Manager) sendToChannel(ch models.NotificationChannel, notification Notification) {
	provider, err := NewProvider(ch.Type, ch.Config)
	if err != nil {
		// Covers the SSRF/domain checks too: a stored URL that now resolves to a
		// private address is refused here, before anything is sent.
		log.Printf("[Manager] Channel %s (%s) not sendable: %v", ch.Name, ch.Type, err)
		return
	}

	// Create history record
	history := &models.NotificationHistory{
		ChannelID:   ch.ID,
		ChannelName: ch.Name,
		ChannelType: ch.Type,
		AlertType:   notification.AlertType,
		Kind:        notification.kind(),
		Severity:    notification.Severity,
		Message:     notification.record(),
		Status:      "pending",
		Note:        notification.Note,
		IncidentID:  notification.AckID,
		RetryCount:  0,
		CreatedAt:   time.Now(),
	}

	// Add optional fields
	if notification.RuleID != "" {
		history.RuleID = &notification.RuleID
	}
	if notification.HostID != "" {
		history.HostID = &notification.HostID
	}
	if notification.HostName != "" {
		history.HostName = &notification.HostName
	}
	if notification.ServiceID != "" {
		history.ServiceID = &notification.ServiceID
	}
	if notification.ServiceName != "" {
		history.ServiceName = &notification.ServiceName
	}

	// Save history
	if err := m.historyRepo.Create(history); err != nil {
		log.Printf("Failed to create notification history: %v", err)
	}

	// Send notification with retry logic
	maxRetries := 3
	var lastErr error

	for attempt := 0; attempt < maxRetries; attempt++ {
		if attempt > 0 {
			// Exponential backoff: 4s, 8s — but cancel immediately on shutdown
			backoffDuration := time.Duration(1<<uint(attempt)) * 2 * time.Second
			log.Printf("Retrying alert to %s (%s) in %v (attempt %d/%d)",
				ch.Name, ch.Type, backoffDuration, attempt+1, maxRetries)

			select {
			case <-time.After(backoffDuration):
				// continue to next attempt
			case <-m.ctx.Done():
				log.Printf("[Manager] Shutdown: cancelled pending retry for channel %s", ch.Name)
				if history.ID > 0 {
					m.historyRepo.UpdateStatus(history.ID, "failed", "shutdown")
				}
				return
			}

			// Update retry count
			if history.ID > 0 {
				m.historyRepo.IncrementRetry(history.ID)
			}
		}

		// Attempt to send
		if err := provider.Send(notification); err != nil {
			lastErr = err
			log.Printf("Failed to send alert to %s (%s) (attempt %d/%d): %v",
				ch.Name, ch.Type, attempt+1, maxRetries, err)
			continue // Retry
		}

		// Success!
		log.Printf("Alert sent to %s (%s) for service %s", ch.Name, ch.Type, notification.ServiceName)
		if history.ID > 0 {
			m.historyRepo.UpdateStatus(history.ID, "sent", "")
		}
		return
	}

	// All retries failed
	log.Printf("All retries exhausted for alert to %s (%s): %v", ch.Name, ch.Type, lastErr)
	if history.ID > 0 {
		errMsg := lastErr.Error()
		m.historyRepo.UpdateStatus(history.ID, "failed", errMsg)
	}
}
