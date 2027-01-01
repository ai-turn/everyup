package handlers

import (
	"errors"
	"net/url"
	"time"

	"github.com/gofiber/fiber/v2"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// requestActor is who made the request, as stored in acknowledgements: the user's name, or
// "토큰 <name>" for an API token (the audit log's actor, see actorOf). userID is nil for a token,
// so only an admin can withdraw a token's acknowledgement.
func requestActor(c *fiber.Ctx) (name string, userID *int64) {
	switch a := actorOf(c); a.Kind {
	case models.ActorToken:
		return "토큰 " + a.Name, nil
	case models.ActorUser:
		return a.Name, &a.UserID
	}
	return "", nil
}

// incidentView is one outage or rule breach for the acknowledgement page and the monitor header.
type incidentView struct {
	ID         string `json:"id"`   // "12" outage, "b-5" breach (the alert link's ID)
	Kind       string `json:"kind"` // "outage" | "breach"
	TargetName string `json:"targetName"`
	TargetID   string `json:"targetId"` // monitor ID; a breach's host (resource rule) or "-" (request rule)
	TargetPath string `json:"targetPath"`
	// Disk is the mount a disk_forecast breach is about ("" from a server that reports a single disk).
	Disk    *string `json:"disk,omitempty"`
	Message string  `json:"message,omitempty"`
	Rule    string  `json:"rule,omitempty"`   // breaches only: the rule that fired
	Metric  string  `json:"metric,omitempty"` // breaches only: what it watches
	// Severity decides the page's status: an outage is critical, a breach has its rule's severity.
	Severity   string                  `json:"severity"`
	ServerID   string                  `json:"serverId,omitempty"` // the target's server, for the header's 서버 row
	ServerName string                  `json:"serverName,omitempty"`
	StartedAt  time.Time               `json:"startedAt"`
	ResolvedAt *time.Time              `json:"resolvedAt,omitempty"`
	Ack        *models.Acknowledgement `json:"ack,omitempty"`
}

func (h *IncidentHandler) view(a *database.Acked) incidentView {
	v := incidentView{
		ID: alerter.AckLinkID(a), Kind: "outage", TargetName: a.TargetName, TargetID: a.TargetID, Message: a.Message,
		StartedAt: a.StartedAt, ResolvedAt: a.ResolvedAt, Ack: a.Ack,
		TargetPath: "/uptime/" + url.PathEscape(a.TargetID), Severity: string(models.AlertSeverityCritical),
	}
	serverKey := a.TargetID
	if !a.Breach {
		if svc, err := h.serviceRepo.GetByID(a.TargetID); err == nil && svc != nil && svc.ServerID != "" {
			v.TargetPath = "/servers/" + url.PathEscape(svc.ServerID) + "/monitors/" + url.PathEscape(a.TargetID)
		}
	} else {
		v.Kind = "breach"
		v.TargetPath = alerter.HistoryPath
		if rule, err := h.ruleRepo.GetByID(a.RuleID); err == nil && rule != nil {
			v.Rule = rule.Name
			v.Metric = string(rule.Metric)
			v.Severity = string(rule.Severity)
			switch rule.Type {
			case models.AlertRuleTypeResource:
				if rule.Metric == models.AlertMetricDBAttention {
					break // below, with its server
				}
				if host, mount, disk := database.SplitDiskTarget(a.TargetID); disk {
					v.TargetID, v.Disk = host, &mount
				}
				v.TargetPath = "/infrastructure/" + url.PathEscape(v.TargetID)
			case models.AlertRuleTypeRequest:
				serverKey = ruleTargetKey(rule)
				v.TargetPath = alerter.AppPath(alerter.AlertTypeApiRequest, alerter.RuleApp(rule))
			}
		}
	}
	v.ServerID, v.ServerName = h.repo.ServerOf(serverKey)
	if v.Metric == string(models.AlertMetricDBAttention) && v.ServerID != "" {
		v.TargetPath = alerter.DatabasePath(v.ServerID, a.TargetID)
	}
	if v.TargetPath == alerter.HistoryPath && serverKey != a.TargetID && v.ServerID != "" {
		v.TargetPath = alerter.ServerRequestsPath(v.ServerID) // a request rule on a whole Docker Collector
	}
	return v
}

// ruleTargetKey is what a request rule watches, for ServerOf: its app, else its Docker Collector.
func ruleTargetKey(rule *models.AlertRule) string {
	if rule.ServiceID != nil && *rule.ServiceID != "" {
		return *rule.ServiceID
	}
	if rule.AgentID != nil {
		return *rule.AgentID
	}
	return ""
}

// load reads the :id outage or breach. On nil the error response is already written.
func (h *IncidentHandler) load(c *fiber.Ctx) (*database.Acked, error) {
	id, breach, ok := alerter.ParseAckLinkID(c.Params("id"))
	if !ok {
		return nil, fail(c, fiber.StatusBadRequest, ErrCodeInvalidRequest, "invalid incident id")
	}
	a, err := h.repo.GetAcked(id, breach)
	if err != nil {
		return nil, internalError(c, ErrCodeDatabase, err)
	}
	if a == nil {
		return nil, fail(c, fiber.StatusNotFound, ErrCodeNotFound, "incident not found")
	}
	return a, nil
}

// Get returns one outage or breach (GET /incidents/:id).
func (h *IncidentHandler) Get(c *fiber.Ctx) error {
	a, err := h.load(c)
	if a == nil {
		return err
	}
	return c.JSON(fiber.Map{"success": true, "data": h.view(a)})
}

// Compare sets the server right before an uptime outage against the same time from the first failed check
// (GET /incidents/:id/compare). Rule breaches have no checks to find that moment by.
func (h *IncidentHandler) Compare(c *fiber.Ctx) error {
	a, err := h.load(c)
	if a == nil {
		return err
	}
	if a.Breach {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidRequest, "only an uptime outage can be compared")
	}
	serverID, _ := h.repo.ServerOf(a.TargetID)
	var keep config.RetentionConfig
	if cfg := config.Get(); cfg != nil {
		keep = cfg.Retention
	}
	out, err := h.repo.Compare(a, serverID, time.Now(), time.Duration(orDefault(keep.ApiRequestsDays, 14))*24*time.Hour, config.GetRetentionDuration(keep.Logs))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": out})
}

// Ack acknowledges an open outage or breach (POST /incidents/:id/ack, body {"source":"link"}
// optional). Viewers may do it (RoleGuard exception). Acknowledging twice keeps the first one.
func (h *IncidentHandler) Ack(c *fiber.Ctx) error {
	a, err := h.load(c)
	if a == nil {
		return err
	}
	var body struct {
		Source string `json:"source"`
	}
	_ = c.BodyParser(&body)
	source := models.AckSourceScreen
	if body.Source == models.AckSourceLink {
		source = models.AckSourceLink
	}
	actor, userID := requestActor(c)
	if actor == "" {
		return fail(c, fiber.StatusUnauthorized, "UNAUTHORIZED", "Missing or invalid authorization token")
	}
	ack := models.Acknowledgement{By: actor, ByUserID: userID, At: time.Now(), Source: source}
	took, err := h.repo.Acknowledge(a.ID, a.Breach, ack)
	if errors.Is(err, database.ErrNotOpen) {
		return fail(c, fiber.StatusConflict, "INCIDENT_RESOLVED", "This incident has already recovered")
	}
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if took {
		a.Ack = &ack
		RecordAudit(c, models.AuditIncident, "incident.ack", a.TargetName, alerter.AckLinkID(a), nil)
		if h.evaluator != nil {
			go h.evaluator.Acknowledged(a, actor)
		}
	} else if a, err = h.repo.GetAcked(a.ID, a.Breach); err != nil || a == nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": h.view(a)})
}

// Unack withdraws an acknowledgement (DELETE /incidents/:id/ack). Only the person who
// acknowledged and admins may; repeats resume.
func (h *IncidentHandler) Unack(c *fiber.Ctx) error {
	a, err := h.load(c)
	if a == nil {
		return err
	}
	if a.Ack == nil {
		return c.JSON(fiber.Map{"success": true, "data": h.view(a)})
	}
	user, _ := c.Locals("user").(*models.User)
	_, actorID := requestActor(c)
	own := actorID != nil && a.Ack.ByUserID != nil && *actorID == *a.Ack.ByUserID
	if user == nil || (user.Role != models.RoleAdmin && !own) {
		return fail(c, fiber.StatusForbidden, "FORBIDDEN", "Only the person who acknowledged it or an admin can withdraw it")
	}
	if err := h.repo.Unacknowledge(a.ID, a.Breach); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	a.Ack = nil
	RecordAudit(c, models.AuditIncident, "incident.unack", a.TargetName, alerter.AckLinkID(a), nil)
	if h.evaluator != nil {
		h.evaluator.Unacknowledged(a)
	}
	return c.JSON(fiber.Map{"success": true, "data": h.view(a)})
}
