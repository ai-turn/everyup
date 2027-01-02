package handlers

import (
	"errors"
	"strconv"
	"sync"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/directtelemetry"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// ObservedServiceHandler manages Agent-free OTLP targets and credentials.
type ObservedServiceHandler struct {
	manager    *directtelemetry.Manager
	logRepo    *database.LogRepository
	metricRepo *database.OtelMetricRepository
	reqRepo    *database.ApiRequestRepository
	spanRepo   *database.SpanRepository

	requestCounts requestCountsCache
}

func NewObservedServiceHandler() *ObservedServiceHandler {
	return &ObservedServiceHandler{
		manager:    directtelemetry.NewManager(),
		logRepo:    database.NewLogRepository(),
		metricRepo: database.NewOtelMetricRepository(),
		reqRepo:    database.NewApiRequestRepository(),
		spanRepo:   database.NewSpanRepository(),
	}
}

func (h *ObservedServiceHandler) GetMetricCatalog(c *fiber.Ctx) error {
	sources, err := h.metricRepo.ListMetricSources()
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	// The list must flag the same metrics the detail's 확인 필요 does, so each app and container goes
	// through the same health scan with its own rules.
	now := time.Now().UTC()
	found := make([][]models.ObservedServiceMetricName, len(sources))
	if err := database.InParallel(len(sources), func(i int) error {
		source := sources[i]
		rules, err := database.NewAlertRuleRepository().GetEnabledOtelMetricRules(source.ServiceID, source.AgentID, source.Name)
		if err != nil {
			return err
		}
		health, err := h.metricRepo.MetricHealth(&models.OtelMetricFilter{ServiceID: source.ServiceID, AgentID: source.AgentID, ServiceName: source.Name}, rules, now)
		if err != nil {
			return err
		}
		for _, metric := range health.Metrics {
			found[i] = append(found[i], models.ObservedServiceMetricName{ServiceID: source.ServiceID, AgentID: source.AgentID, ServiceKey: source.Key, OtelMetricName: metric})
		}
		return nil
	}); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	out := []models.ObservedServiceMetricName{}
	for _, metrics := range found {
		out = append(out, metrics...)
	}
	return c.JSON(fiber.Map{"success": true, "data": out})
}

// maxRequestCountsWindow bounds the scan over every target: the database has one
// connection, so a long window would hold up all other requests.
const maxRequestCountsWindow = time.Hour

// requestCountsReuse is how long one result answers the same moving window. At
// 100 requests a second the scan takes tens of milliseconds, and every open screen
// asks for it.
const requestCountsReuse = 3 * time.Second

type requestCountsCache struct {
	sync.Mutex
	from, to, at time.Time
	counts       []models.ApiRequestCount
}

// GetRequestCounts returns the request and error counts of every app and
// container in one call, for judging server state. Targets without requests in
// the window are left out.
// GET /observed-services/request-counts?from=&to=
func (h *ObservedServiceHandler) GetRequestCounts(c *fiber.Ctx) error {
	window, _ := requestWindowFilter(c, models.ApiRequestFilter{})
	if window.From.IsZero() || window.To.Before(window.From) || window.To.Sub(window.From) > maxRequestCountsWindow {
		return agentBadRequest(c, ErrCodeInvalidRequest, "from and to are required and may span at most one hour")
	}
	cache := &h.requestCounts
	cache.Lock()
	defer cache.Unlock()
	if cache.counts == nil || time.Since(cache.at) >= requestCountsReuse ||
		window.From.Sub(cache.from).Abs() >= requestCountsReuse || window.To.Sub(cache.to).Abs() >= requestCountsReuse {
		counts, err := h.reqRepo.WindowCounts(window.From, window.To, "")
		if err != nil {
			return internalError(c, ErrCodeDatabase, err)
		}
		cache.from, cache.to, cache.at, cache.counts = window.From, window.To, time.Now(), counts
	}
	return c.JSON(fiber.Map{"success": true, "data": cache.counts})
}

func (h *ObservedServiceHandler) GetAll(c *fiber.Ctx) error {
	services, err := h.manager.GetAll(models.TelemetrySignal(c.Query("signal")))
	if err != nil {
		return observedServiceError(c, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": services})
}

func (h *ObservedServiceHandler) GetByID(c *fiber.Ctx) error {
	service, err := h.manager.GetByID(c.Params("id"))
	if err != nil {
		return observedServiceError(c, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": service})
}

func (h *ObservedServiceHandler) Create(c *fiber.Ctx) error {
	var input models.ObservedServiceInput
	if err := c.BodyParser(&input); err != nil {
		return agentBadRequest(c, ErrCodeInvalidRequest, "invalid request body")
	}
	setup, err := h.manager.Create(input)
	if err != nil {
		return observedServiceError(c, err)
	}
	recordAudit(c, models.AuditMonitor, "app.create", input.Name, "", nil)
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{"success": true, "data": setup})
}

func (h *ObservedServiceHandler) Update(c *fiber.Ctx) error {
	var input models.ObservedServiceInput
	if err := c.BodyParser(&input); err != nil {
		return agentBadRequest(c, ErrCodeInvalidRequest, "invalid request body")
	}
	before, _ := h.manager.GetByID(c.Params("id"))
	service, err := h.manager.Update(c.Params("id"), input)
	if err != nil {
		return observedServiceError(c, err)
	}
	if before != nil && service != nil {
		recordAuditUpdate(c, models.AuditMonitor, "app.update", service.Name, service.ID, before, service)
	}
	return c.JSON(fiber.Map{"success": true, "data": service})
}

func (h *ObservedServiceHandler) RotateKey(c *fiber.Ctx) error {
	setup, err := h.manager.RotateKey(c.Params("id"))
	if err != nil {
		return observedServiceError(c, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": setup})
}

func (h *ObservedServiceHandler) RevokeKey(c *fiber.Ctx) error {
	service, err := h.manager.RevokeKey(c.Params("id"))
	if err != nil {
		return observedServiceError(c, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": service})
}

// logQueryTime is how long a query may go through logs. The browser gives up after 15 seconds
// (REQUEST_TIMEOUT_MS); this is less, so that the answer can say why, and nothing runs on for nobody.
const logQueryTime = 13 * time.Second

// logFilterFromQuery reads the log conditions of a request. The log list and its histogram both use
// it, for apps and containers alike, so the two always count the same logs. The caller adds whose logs.
func logFilterFromQuery(c *fiber.Ctx) models.LogFilter {
	window := windowOf(c, 0)
	limit, _ := strconv.Atoi(c.Query("limit", "100"))
	if limit <= 0 {
		limit = 100
	}
	if limit > 1000 {
		limit = 1000
	}
	offset, _ := strconv.Atoi(c.Query("offset", "0"))
	if offset < 0 {
		offset = 0
	}
	return models.LogFilter{
		Level:       models.LogLevel(c.Query("level")),
		Search:      c.Query("search"),
		TraceID:     c.Query("traceId"),
		Fingerprint: c.Query("fingerprint"),
		AttrKey:     c.Query("attrKey"),
		AttrValue:   c.Query("attrValue"),
		From:        window.From,
		To:          window.To,
		Limit:       limit,
		Offset:      offset,
		Deadline:    time.Now().Add(logQueryTime),
	}
}

func directLogFilter(c *fiber.Ctx) models.LogFilter {
	filter := logFilterFromQuery(c)
	filter.ServiceID = c.Params("id")
	return filter
}

func (h *ObservedServiceHandler) GetLogs(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalLogs); err != nil {
		return observedServiceError(c, err)
	}
	logs, total, err := h.logRepo.GetAll(directLogFilter(c))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"data": logs, "total": total}})
}

func (h *ObservedServiceHandler) GetLogHistogram(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalLogs); err != nil {
		return observedServiceError(c, err)
	}
	step := windowOf(c, 0).barStep(c)
	buckets, err := h.logRepo.Histogram(directLogFilter(c), step)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return logHistogram(c, buckets, step)
}

// GetLogPatterns returns the most frequent errors and warnings among the logs of the list's conditions.
// GET /observed-services/:id/log-patterns
func (h *ObservedServiceHandler) GetLogPatterns(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalLogs); err != nil {
		return observedServiceError(c, err)
	}
	return logPatterns(c, h.logRepo, directLogFilter(c))
}

// maxLogPatterns is how many patterns a list has at most.
const maxLogPatterns = 50

func logPatterns(c *fiber.Ctx, repo *database.LogRepository, filter models.LogFilter) error {
	patterns, err := repo.FilteredPatterns(filter, maxLogPatterns)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": patterns})
}

// logHistogram answers with the buckets and their length, or, to a caller that chose the length, with the
// buckets alone.
func logHistogram(c *fiber.Ctx, buckets []models.LogHistogramBucket, step time.Duration) error {
	if c.Query("bucketMins") != "" {
		return c.JSON(fiber.Map{"success": true, "data": buckets})
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"stepSeconds": stepSeconds(step), "buckets": buckets}})
}

func (h *ObservedServiceHandler) GetLogFilter(c *fiber.Ctx) error {
	service, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalLogs)
	if err != nil {
		return observedServiceError(c, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"levels": service.LogLevelFilter}})
}

func (h *ObservedServiceHandler) SetLogFilter(c *fiber.Ctx) error {
	var req struct {
		Levels []models.LogLevel `json:"levels"`
	}
	if err := c.BodyParser(&req); err != nil {
		return agentBadRequest(c, ErrCodeInvalidRequest, "invalid request body")
	}
	service, err := h.manager.SetLogLevelFilter(c.Params("id"), req.Levels)
	if err != nil {
		return observedServiceError(c, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"levels": service.LogLevelFilter}})
}

func (h *ObservedServiceHandler) GetOtelMetricNames(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalMetrics); err != nil {
		return observedServiceError(c, err)
	}
	names, err := h.metricRepo.ListNames(&models.OtelMetricFilter{ServiceID: c.Params("id")})
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if names == nil {
		names = []models.OtelMetricName{}
	}
	return c.JSON(fiber.Map{"success": true, "data": names})
}

func (h *ObservedServiceHandler) GetOtelMetricPoints(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalMetrics); err != nil {
		return observedServiceError(c, err)
	}
	name := c.Query("name")
	if name == "" {
		return agentBadRequest(c, ErrCodeValidation, "name query parameter is required")
	}
	filter := &models.OtelMetricFilter{ServiceID: c.Params("id"), MetricName: name}
	applyMetricWindow(c, filter)
	if limit, _ := strconv.Atoi(c.Query("limit", "0")); limit > 0 {
		filter.Limit = limit
	}
	points, err := h.metricRepo.ListPoints(filter)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if points == nil {
		points = []models.OtelMetric{}
	}
	return c.JSON(fiber.Map{"success": true, "data": points})
}

// GetTraces lists the direct service's traces, newest or slowest first.
func (h *ObservedServiceHandler) GetTraces(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalTraces); err != nil {
		return observedServiceError(c, err)
	}
	filter := &models.TraceFilter{ServiceID: c.Params("id")}
	applyTraceQuery(c, filter)
	traces, err := h.spanRepo.ListTraces(filter)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if traces == nil {
		traces = []models.TraceSummary{}
	}
	return c.JSON(fiber.Map{"success": true, "data": traces})
}

// GetOtelMetricQuantiles returns p50/p95/p99 recovered from an explicit
// histogram's stored buckets, or null data when the metric is not a histogram.
func (h *ObservedServiceHandler) GetOtelMetricQuantiles(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalMetrics); err != nil {
		return observedServiceError(c, err)
	}
	name := c.Query("name")
	if name == "" {
		return agentBadRequest(c, ErrCodeValidation, "name query parameter is required")
	}
	filter := &models.OtelMetricFilter{ServiceID: c.Params("id"), MetricName: name}
	applyMetricWindow(c, filter)
	if err := applyMetricSelection(c, filter); err != nil {
		return agentBadRequest(c, ErrCodeValidation, err.Error())
	}
	quantiles, err := h.metricRepo.HistogramQuantiles(filter)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": quantiles})
}

func directApiRequestFilter(c *fiber.Ctx) (*models.ApiRequestFilter, time.Duration) {
	limit, _ := strconv.Atoi(c.Query("limit", "100"))
	if limit <= 0 {
		limit = 100
	}
	if limit > 200 {
		limit = 200
	}
	offset, _ := strconv.Atoi(c.Query("offset", "0"))
	if offset < 0 {
		offset = 0
	}
	filter := models.ApiRequestFilter{
		ServiceID:  c.Params("id"),
		Search:     c.Query("search"),
		ErrorsOnly: c.Query("errorsOnly") == "true",
		TraceID:    c.Query("traceId"),
		Limit:      limit,
		Offset:     offset,
		// One endpoint from the endpoint table: exact template, not the q substring.
		PathTemplate: c.Query("pathTemplate"),
		ErrorMessage: requestErrorMessage(c),
	}
	if method := c.Query("method"); method != "" {
		filter.Methods = []string{method}
	}
	filter.MinStatus, _ = strconv.Atoi(c.Query("minStatus", "0"))
	filter.MaxStatus, _ = strconv.Atoi(c.Query("maxStatus", "0"))
	return requestWindowFilter(c, filter)
}

func (h *ObservedServiceHandler) GetRequests(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalTraces); err != nil {
		return observedServiceError(c, err)
	}
	filter, _ := directApiRequestFilter(c)
	requests, total, err := h.reqRepo.List(filter)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if requests == nil {
		requests = []models.ApiRequest{}
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"data": requests, "total": total}})
}

func (h *ObservedServiceHandler) GetRequestStats(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalTraces); err != nil {
		return observedServiceError(c, err)
	}
	filter, step := directApiRequestFilter(c)
	stats, err := h.reqRepo.RequestStats(filter, step)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": stats})
}

// GetRequestOverview is the trends, the kinds of failure and the endpoints of one window together.
// GET /observed-services/:id/request-overview
func (h *ObservedServiceHandler) GetRequestOverview(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalTraces); err != nil {
		return observedServiceError(c, err)
	}
	return requestOverview(c, h.reqRepo)(directApiRequestFilter(c))
}

func (h *ObservedServiceHandler) GetRequestStatusSummary(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalTraces); err != nil {
		return observedServiceError(c, err)
	}
	filter, _ := directApiRequestFilter(c)
	summary, err := h.reqRepo.StatusSummary(filter)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": summary})
}

// GetRequestEndpoints is the endpoint table, with each endpoint's errors and p95 per bucket for the
// table's sparklines.
func (h *ObservedServiceHandler) GetRequestEndpoints(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalTraces); err != nil {
		return observedServiceError(c, err)
	}
	filter, step := directApiRequestFilter(c)
	stats, err := h.reqRepo.EndpointStats(filter, step)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": stats})
}

// GetRequestErrors groups the window's failed requests by endpoint + status +
// message ("오류 유형"). GET /observed-services/:id/request-errors?from=&to=&bucketMins=
func (h *ObservedServiceHandler) GetRequestErrors(c *fiber.Ctx) error {
	if _, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalTraces); err != nil {
		return observedServiceError(c, err)
	}
	filter, step := directApiRequestFilter(c)
	groups, err := h.reqRepo.ErrorGroups(filter, step)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": groups})
}

func (h *ObservedServiceHandler) GetApiExclusions(c *fiber.Ctx) error {
	service, err := h.manager.RequireSignal(c.Params("id"), models.TelemetrySignalTraces)
	if err != nil {
		return observedServiceError(c, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"paths": service.ApiExcludePaths}})
}

func (h *ObservedServiceHandler) SetApiExclusions(c *fiber.Ctx) error {
	var req struct {
		Paths []string `json:"paths"`
	}
	if err := c.BodyParser(&req); err != nil {
		return agentBadRequest(c, ErrCodeInvalidRequest, "invalid request body")
	}
	service, err := h.manager.SetApiExcludePaths(c.Params("id"), req.Paths)
	if err != nil {
		return observedServiceError(c, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"paths": service.ApiExcludePaths}})
}

func (h *ObservedServiceHandler) Delete(c *fiber.Ctx) error {
	before, _ := h.manager.GetByID(c.Params("id"))
	if err := h.manager.Delete(c.Params("id")); err != nil {
		return observedServiceError(c, err)
	}
	if before != nil {
		recordAudit(c, models.AuditMonitor, "app.delete", before.Name, before.ID, nil)
	}
	return c.SendStatus(fiber.StatusNoContent)
}

func observedServiceError(c *fiber.Ctx, err error) error {
	switch {
	case errors.Is(err, directtelemetry.ErrInvalidInput):
		return agentBadRequest(c, ErrCodeValidation, err.Error())
	case errors.Is(err, directtelemetry.ErrNotFound):
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": ErrCodeObservedServiceNotFound},
		})
	case errors.Is(err, directtelemetry.ErrNameTaken):
		return c.Status(fiber.StatusConflict).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": ErrCodeAppNameTaken, "message": err.Error()},
		})
	case errors.Is(err, directtelemetry.ErrSignalDenied):
		return agentBadRequest(c, ErrCodeValidation, "capability is not enabled for this observed service")
	case errors.Is(err, database.ErrServerMissing), errors.Is(err, database.ErrServerNameTaken),
		errors.Is(err, database.ErrServerHasInfrastructure):
		return serverWriteError(c, err)
	default:
		return internalError(c, ErrCodeDatabase, err)
	}
}
