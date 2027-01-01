package handlers

import (
	"log"
	"strconv"
	"time"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/collector"
	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// SystemHandler handles system resource monitoring requests.
type SystemHandler struct {
	manager    *collector.CollectorManager
	metricRepo *database.SystemMetricRepository
	hostRepo   *database.HostRepository
}

// NewSystemHandler creates a new system handler backed by a CollectorManager.
func NewSystemHandler(mgr *collector.CollectorManager) *SystemHandler {
	return &SystemHandler{
		manager:    mgr,
		metricRepo: database.NewSystemMetricRepository(),
		hostRepo:   database.NewHostRepository(),
	}
}

// getHostID extracts the hostId from route params, falling back to "local".
func (h *SystemHandler) getHostID(c *fiber.Ctx) string {
	hostID := c.Params("hostId")
	if hostID == "" {
		return "local"
	}
	return hostID
}

// GetInfo returns host system information with current resource snapshot.
// For the local host it reads from the in-process CollectorManager (live data).
// For any other host it reads the latest stored metric from the DB.
func (h *SystemHandler) GetInfo(c *fiber.Ctx) error {
	hostID := h.getHostID(c)

	if hostID == "local" {
		return h.getInfoFromCollector(c, hostID)
	}
	return h.getInfoFromDB(c, hostID)
}

func (h *SystemHandler) getInfoFromCollector(c *fiber.Ctx, hostID string) error {
	info := h.manager.GetLatestInfo(hostID)
	if info != nil {
		return c.JSON(fiber.Map{"success": true, "data": info})
	}
	coll := h.manager.GetCollector(hostID)
	if coll != nil {
		liveInfo, err := coll.GetSystemInfo()
		if err != nil {
			return internalError(c, "COLLECT_FAILED", err)
		}
		return c.JSON(fiber.Map{"success": true, "data": liveInfo})
	}
	return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{
		"success": false,
		"error":   fiber.Map{"code": "NO_COLLECTOR", "message": "No active collector for this host."},
	})
}

func (h *SystemHandler) getInfoFromDB(c *fiber.Ctx, hostID string) error {
	metric, err := h.metricRepo.GetLatestByHost(hostID)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if metric == nil {
		return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NO_DATA", "message": "No metric data yet for this host."},
		})
	}

	info := &models.SystemInfo{
		CPU: models.CPUInfo{Usage: metric.CPUUsage},
		Memory: models.MemInfo{
			Total: metric.MemTotal,
			Used:  metric.MemUsed,
			Usage: metric.MemUsage,
		},
		Disk: models.DiskInfo{
			Total:      metric.DiskTotal,
			Used:       metric.DiskUsed,
			Usage:      metric.DiskUsage,
			ReadSpeed:  metric.DiskRead,
			WriteSpeed: metric.DiskWrite,
		},
		Network: models.NetInfo{In: metric.NetIn, Out: metric.NetOut},
	}

	// A Docker Collector's host.
	cores, _, err := database.NewAgentRepository().HostCapacity(hostID)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	info.CPU.Cores = cores

	// Populate static fields from the host record if available.
	if host, _ := h.hostRepo.GetByID(hostID); host != nil {
		info.Hostname = host.Name
		info.IP = host.IP
	}

	return c.JSON(fiber.Map{"success": true, "data": info})
}

// GetMetricsHistory returns time-series data for chart rendering.
// Reads from the system_metrics DB table for all hosts (local and remote).
// GET /hosts/:hostId/system/metrics?from=&to=&disk=
func (h *SystemHandler) GetMetricsHistory(c *fiber.Ctx) error {
	hostID := h.getHostID(c)
	window := windowOf(c, 6*time.Hour)

	step, long := window.hourly(func(r config.RetentionConfig) string { return r.SystemMetrics })
	var points []models.SystemMetricPoint
	var summary *database.SystemMetricsSummary
	var disks map[string][]database.UsageStep
	var err error
	if long {
		points, summary, disks, err = h.metricRepo.GetLongHistory(hostID, window.From, window.end(), step)
	} else {
		step = window.lineStep()
		points, summary, err = h.metricRepo.GetHistory(hostID, window.From, window.end(), step)
	}
	if err != nil {
		return internalError(c, "HISTORY_FETCH_FAILED", err)
	}
	data := fiber.Map{"range": c.Query("range", "6h"), "stepSeconds": stepSeconds(step), "points": points, "summary": summary}
	// Extras of the disk chart: an error in them must not take the charts away.
	forecasts, err := alerter.SoonFullDisks(hostID, time.Now())
	if err != nil {
		log.Printf("[System] disk forecast of %s: %v", hostID, err)
	} else if len(forecasts) > 0 {
		data["diskForecasts"] = forecasts
	}
	// ?disk= is the disk an alert is about. The points have the fullest one, which may be another.
	if mount, asked := c.Queries()["disk"]; asked {
		points := []fiber.Map{}
		for _, step := range disks[mount] {
			points = append(points, fiber.Map{"timestamp": step.At, "usage": step.Average, "max": step.Max})
		}
		if !long {
			history, err := h.metricRepo.DiskHistory(hostID, window.From, window.end())
			if err != nil {
				return internalError(c, "HISTORY_FETCH_FAILED", err)
			}
			for _, d := range history[mount] {
				points = append(points, fiber.Map{"timestamp": d.At.UTC(), "usage": d.Percent()})
			}
		}
		data["disk"] = fiber.Map{"mount": mount, "points": points}
	}
	return c.JSON(fiber.Map{"success": true, "data": data})
}

// GetProcesses returns the top N processes.
// Only available for the local host; remote hosts return 503.
func (h *SystemHandler) GetProcesses(c *fiber.Ctx) error {
	hostID := h.getHostID(c)

	coll := h.manager.GetCollector(hostID)
	if coll == nil {
		return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "NO_COLLECTOR",
				"message": "Process list is only available for locally monitored hosts.",
			},
		})
	}

	limit, _ := strconv.Atoi(c.Query("limit", "10"))
	sortBy := c.Query("sort", "cpu")

	processes, err := coll.GetProcesses(limit, sortBy)
	if err != nil {
		return internalError(c, "PROCESS_FETCH_FAILED", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": processes})
}
