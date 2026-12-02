package handlers

import (
	"errors"
	"net/url"
	"reflect"
	"time"

	"github.com/gofiber/fiber/v2"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// AuditRecorder records who did what. The audit-log feature implements it and assigns Audit;
// until then nothing is recorded.
type AuditRecorder interface {
	Record(c *fiber.Ctx, action, target string)
}

type noAudit struct{}

func (noAudit) Record(*fiber.Ctx, string, string) {}

// Audit is the recorder handlers report to.
var Audit AuditRecorder = noAudit{}

// requestActor is who made the request, as stored in acknowledgements: the user's name, or
// "토큰 <name>" for an API token. userID is nil for a token, so only an admin can withdraw a
// token's acknowledgement. The API token middleware puts the token in c.Locals("apiToken") (a
// pointer to a struct with a Name field) next to its creator in c.Locals("user").
func requestActor(c *fiber.Ctx) (name string, userID *int64) {
	if v := reflect.ValueOf(c.Locals("apiToken")); v.Kind() == reflect.Pointer && !v.IsNil() {
		if f := v.Elem().FieldByName("Name"); f.Kind() == reflect.String {
			return "토큰 " + f.String(), nil
		}
	}
	user, _ := c.Locals("user").(*models.User)
	if user == nil {
		return "", nil
	}
	name = user.Name
	if name == "" {
		name = user.Username
	}
	id := user.ID
	return name, &id
}

// incidentView is one outage or rule breach for the acknowledgement page and the monitor header.
type incidentView struct {
	ID         string                  `json:"id"`   // "12" outage, "b-5" breach (the alert link's ID)
	Kind       string                  `json:"kind"` // "outage" | "breach"
	TargetName string                  `json:"targetName"`
	TargetPath string                  `json:"targetPath"`
	Message    string                  `json:"message,omitempty"`
	StartedAt  time.Time               `json:"startedAt"`
	ResolvedAt *time.Time              `json:"resolvedAt,omitempty"`
	Ack        *models.Acknowledgement `json:"ack,omitempty"`
}

func (h *IncidentHandler) view(a *database.Acked) incidentView {
	v := incidentView{
		ID: alerter.AckLinkID(a), Kind: "outage", TargetName: a.TargetName, Message: a.Message,
		StartedAt: a.StartedAt, ResolvedAt: a.ResolvedAt, Ack: a.Ack,
		TargetPath: "/uptime/" + url.PathEscape(a.TargetID),
	}
	if !a.Breach {
		if svc, err := h.serviceRepo.GetByID(a.TargetID); err == nil && svc != nil && svc.ServerID != "" {
			v.TargetPath = "/servers/" + url.PathEscape(svc.ServerID) + "/monitors/" + url.PathEscape(a.TargetID)
		}
		return v
	}
	v.Kind = "breach"
	v.TargetPath = "/alerts?tab=history"
	if rule, err := h.ruleRepo.GetByID(a.RuleID); err == nil && rule != nil && rule.Type == models.AlertRuleTypeResource {
		v.TargetPath = "/infrastructure/" + url.PathEscape(a.TargetID)
	}
	return v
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
		Audit.Record(c, "incident.ack", a.TargetName)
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
	Audit.Record(c, "incident.unack", a.TargetName)
	if h.evaluator != nil {
		h.evaluator.Unacknowledged(a)
	}
	return c.JSON(fiber.Map{"success": true, "data": h.view(a)})
}
