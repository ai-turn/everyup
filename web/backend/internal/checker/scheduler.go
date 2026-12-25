package checker

import (
	"context"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/robfig/cron/v3"
)

// Scheduler manages periodic uptime checks.
// Check execution logic lives in runner.go.
// Metric/incident DB writes live in recorder.go.
type Scheduler struct {
	cron         *cron.Cron
	entries      map[string]cron.EntryID
	httpChecker  *HTTPChecker
	tcpChecker   *TCPChecker
	icmpChecker  *ICMPChecker
	serviceRepo  *database.ServiceRepository
	metricRepo   *database.MetricRepository
	incidentRepo *database.IncidentRepository
	logRepo      *database.LogRepository
	// maintenanceRepo says whether a check falls in a maintenance window (점검 시간).
	maintenanceRepo *database.MaintenanceRepository

	// When this process started; push monitors wait a full interval from here (see pushDue).
	startedAt time.Time

	// Track consecutive failures
	failureCounts map[string]int
	mu            sync.Mutex

	// Service rule evaluator for endpoint alert rules
	serviceEvaluator *alerter.ServiceRuleEvaluator

	// Canceled by Stop, so a running cleanup ends between two batches.
	ctx  context.Context
	stop context.CancelFunc
}

// cronParser reads the schedules here: six fields, seconds first.
var cronParser = cron.NewParser(cron.Second | cron.Minute | cron.Hour | cron.Dom | cron.Month | cron.Dow | cron.Descriptor)

// NewScheduler creates a new scheduler
func NewScheduler() *Scheduler {
	ctx, stop := context.WithCancel(context.Background())
	return &Scheduler{
		ctx:             ctx,
		stop:            stop,
		cron:            cron.New(cron.WithParser(cronParser)),
		entries:         make(map[string]cron.EntryID),
		httpChecker:     NewHTTPChecker(),
		tcpChecker:      NewTCPChecker(),
		icmpChecker:     NewICMPChecker(),
		serviceRepo:     database.NewServiceRepository(),
		metricRepo:      database.NewMetricRepository(),
		incidentRepo:    database.NewIncidentRepository(),
		logRepo:         database.NewLogRepository(),
		maintenanceRepo: database.NewMaintenanceRepository(),
		failureCounts:   make(map[string]int),
		startedAt:       time.Now(),
	}
}

// SetServiceEvaluator sets the evaluator for endpoint-based alert rules
func (s *Scheduler) SetServiceEvaluator(e *alerter.ServiceRuleEvaluator) {
	s.serviceEvaluator = e
}

// Start starts the scheduler with configured services
func (s *Scheduler) Start(services []config.ServiceConfig) error {
	// Sync services to database
	if err := s.syncServices(services); err != nil {
		return err
	}

	// Schedule checks for each service from DB
	allServices, err := s.serviceRepo.GetAll()
	if err != nil {
		return err
	}

	// Before the checks start: once they run, an incident still open is a real one.
	if err := s.incidentRepo.CloseRecovered(); err != nil {
		log.Printf("Failed to close the incidents left open: %v", err)
	}

	for _, svc := range allServices {
		if svc.IsActive {
			service := svc // Create local copy
			s.AddService(&service)
		}
	}

	s.cron.AddFunc(cleanupSpec, s.cleanup)

	s.cron.Start()
	log.Printf("Scheduler started with %d services", len(allServices))

	return nil
}

// Stop stops the scheduler
func (s *Scheduler) Stop() {
	s.stop()
	s.cron.Stop()
	log.Println("Scheduler stopped")
}

// AddService adds a service to the scheduler
func (s *Scheduler) AddService(svc *models.Service) {
	s.mu.Lock()
	defer s.mu.Unlock()

	// Remove existing if any
	if entryID, ok := s.entries[svc.ID]; ok {
		s.cron.Remove(entryID)
	}

	if !svc.IsActive {
		return
	}

	var spec string
	var scheduleDesc string

	// Determine schedule specification based on type
	if svc.Type == models.ServiceTypePush {
		// Signals arrive on their own; the schedule only looks for a missed one.
		spec = fmt.Sprintf("@every %s", pushTick)
		scheduleDesc = "push"
	} else if svc.ScheduleType == models.ScheduleTypeCron && svc.CronExpression != "" {
		// Use cron expression
		spec = svc.CronExpression
		scheduleDesc = fmt.Sprintf("cron: %s", svc.CronExpression)
	} else {
		// Default to interval-based scheduling
		spec = fmt.Sprintf("@every %ds", svc.Interval)
		scheduleDesc = fmt.Sprintf("interval: %ds", svc.Interval)
	}

	entryID, err := s.cron.AddFunc(spec, func() {
		s.checkService(svc)
	})

	if err != nil {
		log.Printf("Failed to schedule service %s: %v", svc.ID, err)
		return
	}

	s.entries[svc.ID] = entryID
	log.Printf("Scheduled service %s (%s)", svc.ID, scheduleDesc)

	// Run initial check immediately in a goroutine
	go s.checkService(svc)
}

// RemoveService removes an in-memory schedule after its persisted monitor is
// paused or deleted. A running check remains safe because it re-reads the row.
func (s *Scheduler) RemoveService(serviceID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if entryID, ok := s.entries[serviceID]; ok {
		s.cron.Remove(entryID)
		delete(s.entries, serviceID)
	}
	delete(s.failureCounts, serviceID)
}

// syncServices syncs config-file services to the database on startup
func (s *Scheduler) syncServices(services []config.ServiceConfig) error {
	for _, svc := range services {
		existing, err := s.serviceRepo.GetByID(svc.ID)
		if err != nil {
			return err
		}

		req := &models.ServiceCreateRequest{
			ID:             svc.ID,
			Name:           svc.Name,
			Type:           models.ServiceType(svc.Type),
			URL:            svc.URL,
			Method:         svc.Method,
			Host:           svc.Host,
			Port:           svc.Port,
			Headers:        svc.Headers,
			ExpectedStatus: svc.ExpectedStatus,
			Timeout:        svc.Timeout,
			Interval:       svc.Interval,
			Tags:           svc.Tags,
		}

		service := req.ToService()

		if existing == nil {
			if err := s.serviceRepo.Create(service); err != nil {
				log.Printf("Failed to create service %s: %v", svc.ID, err)
			}
		} else {
			// Update existing service fields
			existing.Name = service.Name
			existing.Type = service.Type
			existing.URL = service.URL
			existing.Port = service.Port
			existing.Method = service.Method
			existing.Headers = service.Headers
			existing.ExpectedStatus = service.ExpectedStatus
			existing.Interval = service.Interval
			existing.Timeout = service.Timeout
			existing.Tags = service.Tags
			if err := s.serviceRepo.Update(existing); err != nil {
				log.Printf("Failed to update service %s: %v", svc.ID, err)
			}
		}
	}
	return nil
}
