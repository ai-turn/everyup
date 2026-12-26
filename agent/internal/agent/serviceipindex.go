package agent

import (
	"sync"
	"time"
)

// serviceIPIndex is a concurrency-safe IP -> service-name lookup, refreshed from
// Docker discovery each check cycle, and when an unknown address connects. The telemetry gateway reads it to attribute
// an inbound OTLP connection to a service without the app setting
// OTEL_SERVICE_NAME. It implements telemetrygateway.ServiceResolver.
type serviceIPIndex struct {
	mu          sync.RWMutex
	m           map[string]string
	observerIPs map[string]bool

	load     func() (map[string]string, map[string]bool, error)
	loadMu   sync.Mutex
	loadedAt time.Time
}

func newServiceIPIndex() *serviceIPIndex {
	return &serviceIPIndex{m: map[string]string{}, observerIPs: map[string]bool{}}
}

func (x *serviceIPIndex) replace(m map[string]string, observerIPs map[string]bool) {
	x.mu.Lock()
	x.m = m
	x.observerIPs = observerIPs
	x.mu.Unlock()
}

// Refresh reads the containers again, unless that already happened after since. Containers that
// start between two check cycles send telemetry at once, and one read answers all of them.
func (x *serviceIPIndex) Refresh(since time.Time) error {
	x.loadMu.Lock()
	defer x.loadMu.Unlock()
	if x.load == nil || x.loadedAt.After(since) {
		return nil
	}
	started := time.Now()
	m, observerIPs, err := x.load()
	if err != nil {
		return err
	}
	x.replace(m, observerIPs)
	x.loadedAt = started
	return nil
}

func (x *serviceIPIndex) ServiceNameByIP(ip string) (string, bool) {
	if ip == "" {
		return "", false
	}
	x.mu.RLock()
	defer x.mu.RUnlock()
	name, ok := x.m[ip]
	return name, ok
}

func (x *serviceIPIndex) IsObserverIP(ip string) bool {
	x.mu.RLock()
	defer x.mu.RUnlock()
	return x.observerIPs[ip]
}
