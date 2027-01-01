package handlers

import (
	"errors"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/aiturn/everyup/internal/api/middleware"
	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/dbstatus"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
	collectorlogs "go.opentelemetry.io/proto/otlp/collector/logs/v1"
	collectormetrics "go.opentelemetry.io/proto/otlp/collector/metrics/v1"
	metricspb "go.opentelemetry.io/proto/otlp/metrics/v1"
	resourcepb "go.opentelemetry.io/proto/otlp/resource/v1"
	"google.golang.org/protobuf/proto"
)

// maxServerDatabases is how many databases one server may have.
const maxServerDatabases = 20

// DatabaseHandler serves the databases that are watched, and takes in what their collectors send.
type DatabaseHandler struct {
	repo *database.DBInstanceRepository
}

func NewDatabaseHandler() *DatabaseHandler {
	return &DatabaseHandler{repo: database.NewDBInstanceRepository()}
}

func databaseError(c *fiber.Ctx, err error) error {
	switch {
	case errors.Is(err, database.ErrDBMissing):
		return fail(c, fiber.StatusNotFound, ErrCodeNotFound, "database not found")
	case errors.Is(err, database.ErrServerMissing):
		return agentBadRequest(c, ErrCodeValidation, "server not found")
	}
	return internalError(c, ErrCodeDatabase, err)
}

// List handles GET /databases?serverId=.
func (h *DatabaseHandler) List(c *fiber.Ctx) error {
	list, err := h.repo.Statuses(c.Query("serverId"))
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": list})
}

// Found handles GET /databases/found?serverId=: what the server runs and is not watched yet.
func (h *DatabaseHandler) Found(c *fiber.Ctx) error {
	if c.Query("serverId") == "" {
		return agentBadRequest(c, ErrCodeValidation, "serverId is required")
	}
	list, err := h.repo.Found(c.Query("serverId"))
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": list})
}

func (h *DatabaseHandler) Get(c *fiber.Ctx) error {
	status, err := h.repo.Status(c.Params("id"))
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}
	if status == nil {
		return databaseError(c, database.ErrDBMissing)
	}
	return c.JSON(fiber.Map{"success": true, "data": status})
}

// read fills in the name and the address, and returns a message when the request is invalid.
func (h *DatabaseHandler) read(c *fiber.Ctx, d *models.DBInstance) (string, error) {
	request := struct {
		ServerID, Kind, Container string
		Name, Address             *string
	}{}
	if err := c.BodyParser(&request); err != nil {
		return "invalid request body", nil
	}
	if d.ID == "" {
		d.ID, d.CreatedAt = uuid.NewString(), time.Now()
		d.ServerID, d.Kind, d.Container = strings.TrimSpace(request.ServerID), request.Kind, strings.TrimSpace(request.Container)
	}
	if request.Name != nil {
		d.Name = strings.TrimSpace(*request.Name)
	}
	if request.Address != nil {
		d.Address = strings.TrimSpace(*request.Address)
	}
	d.UpdatedAt = time.Now()
	switch {
	case d.ServerID == "":
		return "serverId is required", nil
	case dbstatus.Labels[d.Kind] == "":
		return "kind is not a known database", nil
	case strings.ContainsAny(d.Address, " \t\r\n'\"\\@?"): // it goes into a command and a connection string; a password does not belong in it
		return "address must be a host, or a host and a port", nil
	}
	for _, field := range []string{d.Name, d.Address, d.Container} {
		if utf8.RuneCountInString(field) > 200 {
			return "each value must be at most 200 characters", nil
		}
	}
	others, err := h.repo.ByServer(d.ServerID)
	if err != nil {
		return "", err
	}
	others = slices.DeleteFunc(others, func(o models.DBInstance) bool { return o.ID == d.ID })
	taken := func(name string) bool {
		return slices.ContainsFunc(others, func(o models.DBInstance) bool { return strings.EqualFold(o.Name, name) })
	}
	if d.Name == "" {
		d.Name = dbstatus.Labels[d.Kind]
		for n := 2; taken(d.Name); n++ {
			d.Name = dbstatus.Labels[d.Kind] + " " + strconv.Itoa(n)
		}
	}
	switch {
	case taken(d.Name):
		return "a database with this name exists on the server", nil
	case len(others) >= maxServerDatabases:
		return "a server can have at most " + strconv.Itoa(maxServerDatabases) + " databases", nil
	}
	return "", nil
}

func (h *DatabaseHandler) Create(c *fiber.Ctx) error {
	var d models.DBInstance
	invalid, err := h.read(c, &d)
	if err == nil && invalid == "" {
		err = h.repo.Create(&d)
	}
	if err != nil {
		return databaseError(c, err)
	}
	if invalid != "" {
		return agentBadRequest(c, ErrCodeValidation, invalid)
	}
	recordAudit(c, models.AuditMonitor, "db.create", d.Name, d.ID, nil)
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{"success": true, "data": d})
}

func (h *DatabaseHandler) Update(c *fiber.Ctx) error {
	before, err := h.repo.GetByID(c.Params("id"))
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}
	if before == nil {
		return databaseError(c, database.ErrDBMissing)
	}
	d := *before
	invalid, err := h.read(c, &d)
	if err == nil && invalid == "" {
		err = h.repo.Update(&d)
	}
	if err != nil {
		return databaseError(c, err)
	}
	if invalid != "" {
		return agentBadRequest(c, ErrCodeValidation, invalid)
	}
	recordAuditUpdate(c, models.AuditMonitor, "db.update", d.Name, d.ID, *before, d)
	return c.JSON(fiber.Map{"success": true, "data": d})
}

func (h *DatabaseHandler) Delete(c *fiber.Ctx) error {
	d, err := h.repo.GetByID(c.Params("id"))
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}
	if d == nil {
		return databaseError(c, database.ErrDBMissing)
	}
	if err := h.repo.Delete(c.Context(), d.ID); err != nil {
		return internalError(c, ErrCodeDelete, err)
	}
	recordAudit(c, models.AuditMonitor, "db.delete", d.Name, d.ID, nil)
	return c.SendStatus(fiber.StatusNoContent)
}

// Trends handles GET /databases/:id/trends. What is older than the samples comes from the hours.
func (h *DatabaseHandler) Trends(c *fiber.Ctx) error {
	w := windowOf(c, time.Hour)
	read, step := h.repo.Trends, w.sampleStep()
	if !w.within(14*24*time.Hour, func(r config.RetentionConfig) string { return strconv.Itoa(r.ApiRequestsDays) + "d" }) {
		read, step = h.repo.LongTrends, w.hourStep()
	}
	points, err := read(c.Params("id"), w.From, w.end(), step)
	if err != nil {
		return databaseError(c, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"stepSeconds": stepSeconds(step), "points": points}})
}

// Queries handles GET /databases/:id/queries?sort=time|avg|calls&limit=.
func (h *DatabaseHandler) Queries(c *fiber.Ctx) error {
	sort := c.Query("sort", "time")
	if !slices.Contains([]string{"time", "avg", "calls"}, sort) {
		return agentBadRequest(c, ErrCodeValidation, "sort must be time, avg or calls")
	}
	w := windowOf(c, time.Hour)
	list, err := h.repo.Queries(c.Params("id"), w.From, w.end(), max(w.barStep(c), time.Minute), sort, min(max(c.QueryInt("limit", 50), 1), 200), 0)
	if err != nil {
		return databaseError(c, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": list})
}

// Query handles GET /databases/:id/queries/:query: one of them, with the same trend.
func (h *DatabaseHandler) Query(c *fiber.Ctx) error {
	id, err := c.ParamsInt("query")
	if err != nil || id <= 0 {
		return fail(c, fiber.StatusNotFound, ErrCodeNotFound, "query not found")
	}
	w := windowOf(c, time.Hour)
	list, err := h.repo.Queries(c.Params("id"), w.From, w.end(), max(w.barStep(c), time.Minute), "time", 1, int64(id))
	if err != nil {
		return databaseError(c, err)
	}
	var query *models.DBQuery // null: it did not run in this time
	if len(list.Queries) > 0 {
		query = &list.Queries[0]
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"stepSeconds": list.StepSeconds, "query": query}})
}

// Blocks handles GET /databases/:id/blocks.
func (h *DatabaseHandler) Blocks(c *fiber.Ctx) error {
	w := windowOf(c, time.Hour)
	blocks, err := h.repo.Blocks(c.Params("id"), w.From, w.end(), min(max(c.QueryInt("limit", 50), 1), 200))
	if err != nil {
		return databaseError(c, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": blocks})
}

// ── What the collectors send ─────────────────────────────────────────────────

// A database's collector sends to its own address, /api/v1/otlp/databases/:id/v1/..., with the key of the
// server's connection. So nothing of it can become an app, a metric or a log line, and what is wrong with
// it does not hold up the server's other data.

// authorize answers the request itself when the database is not one of the key's server.
func (h *DatabaseHandler) authorize(c *fiber.Ctx) (sender string, answered bool, err error) {
	principal, ok := c.Locals("ingestPrincipal").(*middleware.IngestPrincipal)
	if !ok || principal == nil {
		return "", true, unauthorizedOTLP(c)
	}
	d, err := h.repo.GetByID(c.Params("id"))
	if err != nil {
		return "", true, storeError(c, err)
	}
	server := ""
	if principal.AgentID != "" || principal.InfrastructureResourceID != "" {
		if server, err = h.repo.SenderServer(principal.AgentID, principal.InfrastructureResourceID); err != nil {
			return "", true, storeError(c, err)
		}
	}
	// The same answer for both: a key must not find out which databases there are.
	if d == nil || server == "" || d.ServerID != server {
		return "", true, fail(c, fiber.StatusForbidden, ErrCodeForbidden, "this database does not belong to the server of the API key")
	}
	return principal.AgentID + principal.InfrastructureResourceID, false, nil
}

// store keeps the report and answers the request.
func (h *DatabaseHandler) store(c *fiber.Ctx, report *database.DBReport, response proto.Message) error {
	err := h.repo.Store(c.Params("id"), report)
	if errors.Is(err, database.ErrDBMissing) {
		return databaseError(c, err)
	}
	if err != nil {
		return storeError(c, err)
	}
	body, err := proto.Marshal(response)
	if err != nil {
		return err
	}
	c.Set(fiber.HeaderContentType, "application/x-protobuf")
	return c.Send(body)
}

func readDBResource(report *database.DBReport, resource *resourcepb.Resource) {
	attrs := attrsToMap(resource.GetAttributes())
	if kind := dbstatus.KindOf(firstString(attrs, "db.system.name")); kind != "" {
		report.Kind = kind
	}
	if version := firstString(attrs, dbstatus.VersionAttributes...); version != "" && len(version) <= 200 {
		report.Version = version
	}
	if run := firstString(attrs, dbstatus.RunAttribute); run != "" && len(run) <= 200 {
		report.Run = run
	}
}

// IngestMetrics handles POST /otlp/databases/:id/v1/metrics.
func (h *DatabaseHandler) IngestMetrics(c *fiber.Ctx) error {
	sender, answered, err := h.authorize(c)
	if answered {
		return err
	}
	var req collectormetrics.ExportMetricsServiceRequest
	if err := readOTLPRequest(c, &req); err != nil {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidRequest, err.Error())
	}
	report := &database.DBReport{Sender: sender}
	for _, resource := range req.GetResourceMetrics() {
		readDBResource(report, resource.GetResource())
		for _, scope := range resource.GetScopeMetrics() {
			for _, metric := range scope.GetMetrics() {
				points := metric.GetGauge().GetDataPoints()
				if sum := metric.GetSum(); sum != nil {
					points = sum.GetDataPoints()
				}
				for _, p := range points {
					value := p.GetAsDouble()
					if _, whole := p.GetValue().(*metricspb.NumberDataPoint_AsInt); whole {
						value = float64(p.GetAsInt())
					}
					if math.IsNaN(value) || math.IsInf(value, 0) { // neither SQLite nor JSON holds these
						continue
					}
					attrs := attrsToMap(p.GetAttributes())
					if version := firstString(attrs, dbstatus.PointVersion); version != "" && len(version) <= 200 {
						report.Version = version
					}
					report.Points = append(report.Points, dbstatus.Point{Name: metric.GetName(), Attrs: attrs, Value: value, At: timeFromUnixNano(p.GetTimeUnixNano())})
				}
			}
		}
	}
	return h.store(c, report, &collectormetrics.ExportMetricsServiceResponse{})
}

// IngestLogs handles POST /otlp/databases/:id/v1/logs: the queries and the blocks.
func (h *DatabaseHandler) IngestLogs(c *fiber.Ctx) error {
	sender, answered, err := h.authorize(c)
	if answered {
		return err
	}
	var req collectorlogs.ExportLogsServiceRequest
	if err := readOTLPRequest(c, &req); err != nil {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidRequest, err.Error())
	}
	report := &database.DBReport{Sender: sender}
	now := time.Now()
	for _, resource := range req.GetResourceLogs() {
		readDBResource(report, resource.GetResource())
		for _, scope := range resource.GetScopeLogs() {
			for _, record := range scope.GetLogRecords() {
				e := dbstatus.Event{Name: record.GetEventName(), Attrs: attrsToMap(record.GetAttributes()), At: now}
				if nano := max(record.GetTimeUnixNano(), record.GetObservedTimeUnixNano()); nano > 0 {
					e.At = timeFromUnixNano(nano)
				}
				report.Events = append(report.Events, e)
			}
		}
	}
	return h.store(c, report, &collectorlogs.ExportLogsServiceResponse{})
}
