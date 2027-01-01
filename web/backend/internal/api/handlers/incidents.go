package handlers

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/checker"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// IncidentHandler handles incident-related requests
type IncidentHandler struct {
	repo        *database.IncidentRepository
	agentRepo   *database.AgentRepository
	metricRepo  *database.MetricRepository
	serviceRepo *database.ServiceRepository
	ruleRepo    *database.AlertRuleRepository
	evaluator   *alerter.ServiceRuleEvaluator // stops repeats and sends the 확인 notice; nil in some tests
}

// NewIncidentHandler creates a new incident handler
func NewIncidentHandler() *IncidentHandler {
	return &IncidentHandler{
		repo:        database.NewIncidentRepository(),
		agentRepo:   database.NewAgentRepository(),
		metricRepo:  database.NewMetricRepository(),
		serviceRepo: database.NewServiceRepository(),
		ruleRepo:    database.NewAlertRuleRepository(),
	}
}

// SetEvaluator wires the uptime rule evaluator that owns repeat alerts.
func (h *IncidentHandler) SetEvaluator(e *alerter.ServiceRuleEvaluator) { h.evaluator = e }

// GetAll returns all incidents
func (h *IncidentHandler) GetAll(c *fiber.Ctx) error {
	incidents, err := h.repo.GetActive()
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data":    incidents,
	})
}

// GetTimeline merges outage episodes from the subsystems that keep history
// — uptime monitors (`incidents`), Docker services (`agent_service_history`) and
// resource/request rule breaches (`alert_breaches`) — into one newest-first list.
//
// Direct-connection services are not represented: they store only a last-seen
// timestamp, so no episode can be derived. See models.TimelineIncident.
func (h *IncidentHandler) GetTimeline(c *fiber.Ctx) error {
	window := daysWindow(c, 7)
	limit := queryInt(c, "limit", 20, 1, 100)

	// Each source is asked for the full limit; the merge below decides which
	// ones survive. Asking each for limit/2 would drop real episodes whenever
	// one subsystem is quiet.
	uptime, err := h.repo.GetRecentUptimeIncidents(window.From, window.end(), limit)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	docker, err := h.agentRepo.GetAllAgentIncidents(window.From, window.end(), limit)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}

	breaches, err := h.repo.GetRecentBreaches(window.From, window.end(), limit)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}

	now := time.Now()
	out := make([]models.TimelineIncident, 0, len(uptime)+len(docker)+len(breaches))
	for _, in := range uptime {
		out = append(out, uptimeEpisode(in, now))
	}
	for _, in := range docker {
		// The frontend's container page (/servers/:serverId/containers/:key, ADR 0012).
		// The old /services/:agentId/:key path is a fallback for a deactivated Docker
		// Collector, which has no server; the frontend redirects it.
		// The key travels in a path segment and may contain ':' or '/'.
		path := "/services/" + in.AgentID + "/" + encodeURIPathSegment(in.Key)
		if in.ServerID != "" {
			path = "/servers/" + in.ServerID + "/containers/" + encodeURIPathSegment(in.Key)
		}
		out = append(out, models.TimelineIncident{
			Source:      models.IncidentSourceDocker,
			TargetName:  in.ServiceName,
			TargetPath:  path,
			StartedAt:   in.StartedAt,
			EndedAt:     in.EndedAt,
			DurationSec: in.DurationSec,
			Active:      in.Active,
		})
	}

	// A breach opens on its incident page, where it is acknowledged. The name is its server's when
	// the target has one (a request rule's target name is the rule's), so the row reads "server / rule".
	for _, b := range breaches {
		end := now
		if b.ResolvedAt != nil {
			end = *b.ResolvedAt
		}
		name := b.TargetName
		if _, server := h.repo.ServerOf(b.ServerKey); server != "" {
			if name = server; b.Metric == models.AlertMetricDBAttention {
				name += " / " + b.TargetName // the server may have several
			}
		}
		out = append(out, models.TimelineIncident{
			Source:      models.IncidentSourceRule,
			TargetName:  name,
			TargetPath:  "/incidents/" + alerter.AckLinkID(&b.Acked),
			StartedAt:   b.StartedAt,
			EndedAt:     b.ResolvedAt,
			DurationSec: int64(end.Sub(b.StartedAt).Seconds()),
			Active:      b.ResolvedAt == nil,
			Message:     b.Message,
			Ack:         b.Ack,
			Rule:        b.RuleName,
			Severity:    b.Severity,
		})
	}

	sort.SliceStable(out, func(i, j int) bool { return out[i].StartedAt.After(out[j].StartedAt) })
	if len(out) > limit {
		out = out[:limit]
	}

	return c.JSON(fiber.Map{"success": true, "data": out})
}

// encodeURIPathSegment escapes a service key for a URL path segment the same
// way the frontend's encodeURIComponent does.
//
// url.PathEscape is not equivalent: it leaves ':' (and '@', '&', '=', …)
// unescaped because they are legal inside a path segment. Service keys look
// like "shop:payment-worker", and every link in the app is built with
// encodeURIComponent while the server decodes with Fiber's UnescapePath — so a
// raw ':' here would be the one link that does not match the others.
func encodeURIPathSegment(s string) string {
	const unreserved = "-_.!~*'()"
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		ch := s[i]
		switch {
		case ch >= 'A' && ch <= 'Z', ch >= 'a' && ch <= 'z', ch >= '0' && ch <= '9',
			strings.IndexByte(unreserved, ch) >= 0:
			b.WriteByte(ch)
		default:
			b.WriteString(fmt.Sprintf("%%%02X", ch))
		}
	}
	return b.String()
}

// daysWindow is the request's window, or the last days when it has none.
func daysWindow(c *fiber.Ctx, days int) timeWindow {
	return windowOf(c, time.Duration(queryInt(c, "days", days, 1, 365))*24*time.Hour)
}

// queryInt reads a bounded integer query param, falling back to def when the
// value is absent or outside [min, max].
func queryInt(c *fiber.Ctx, name string, def, min, max int) int {
	raw := c.Query(name)
	if raw == "" {
		return def
	}
	parsed, err := strconv.Atoi(raw)
	if err != nil || parsed < min || parsed > max {
		return def
	}
	return parsed
}

// GetByService returns one uptime monitor's outage episodes, newest first.
func (h *IncidentHandler) GetByService(c *fiber.Ctx) error {
	window := daysWindow(c, 90)
	limit := queryInt(c, "limit", 20, 1, 100)
	uptime, err := h.repo.GetUptimeIncidentsForService(c.Params("id"), window.From, window.end(), limit)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	now := time.Now()
	out := make([]models.TimelineIncident, 0, len(uptime))
	for _, in := range uptime {
		ep := uptimeEpisode(in, now)
		if ep.Active && h.evaluator != nil {
			ep.Repeat = h.evaluator.RepeatStateFor(in.ServiceID)
		}
		out = append(out, ep)
	}
	return c.JSON(fiber.Map{"success": true, "data": out})
}

// GetIsolatedFailures returns one monitor's failed checks that did not become an
// outage, newest first. A check belongs to an outage when it falls inside it or
// among the consecutive failures that opened it — the incident starts only at
// the threshold-th failure, so its window reaches back threshold-1 intervals.
func (h *IncidentHandler) GetIsolatedFailures(c *fiber.Ctx) error {
	id := c.Params("id")
	window := daysWindow(c, 90)
	limit := queryInt(c, "limit", 50, 1, 200)
	service, err := h.serviceRepo.GetByID(id)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if service == nil {
		return c.JSON(fiber.Map{"success": true, "data": []models.Metric{}})
	}
	threshold := checker.FailureThreshold(service)
	// Half an interval of slack: checks drift a little from their schedule. A heartbeat monitor opens
	// the outage on the failure itself, and its interval can be a day, so a minute is enough there.
	slack := time.Duration(service.Interval) * time.Second / 2
	if service.Type == models.ServiceTypePush {
		slack = time.Minute
	}
	lookback := time.Duration(threshold-1)*time.Duration(service.Interval)*time.Second + slack
	incidents, err := h.repo.GetUptimeIncidentsForService(id, window.From, window.end().Add(lookback), 100)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	// ponytail: fetch extra and filter in Go — fine while outages are a handful per window.
	failures, err := h.metricRepo.GetFailures(id, window.From, window.end(), limit+200)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	now := time.Now()
	out := make([]models.Metric, 0, limit)
	for _, f := range failures {
		inOutage := false
		for _, in := range incidents {
			end := now
			if in.ResolvedAt != nil {
				end = *in.ResolvedAt
			}
			if !f.CheckedAt.Before(in.StartedAt.Add(-lookback)) && !f.CheckedAt.After(end) {
				inOutage = true
				break
			}
		}
		if !inOutage {
			out = append(out, f)
			if len(out) == limit {
				break
			}
		}
	}
	return c.JSON(fiber.Map{"success": true, "data": out})
}

// uptimeEpisode converts a stored uptime incident; an open one lasts until now.
func uptimeEpisode(in database.UptimeIncident, now time.Time) models.TimelineIncident {
	end := now
	if in.ResolvedAt != nil {
		end = *in.ResolvedAt
	}
	// The frontend's monitor page (/servers/:serverId/monitors/:monitorId). The
	// bare /uptime/ path is a fallback for a monitor without a server, which
	// should not exist; the frontend looks the server up from it.
	path := "/uptime/" + in.ServiceID
	if in.ServerID != "" {
		path = "/servers/" + in.ServerID + "/monitors/" + in.ServiceID
	}
	return models.TimelineIncident{
		Source:      models.IncidentSourceUptime,
		TargetName:  in.ServiceName,
		TargetPath:  path,
		StartedAt:   in.StartedAt,
		EndedAt:     in.ResolvedAt,
		DurationSec: int64(end.Sub(in.StartedAt).Seconds()),
		Active:      in.ResolvedAt == nil,
		Message:     in.Message,
		ID:          in.ID,
		Ack:         in.Ack,
	}
}
