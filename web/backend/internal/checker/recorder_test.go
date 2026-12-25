package checker

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// incidentFixture is one HTTP monitor with the failure threshold at 3.
func incidentFixture(t *testing.T) (svc *models.Service, check func(s *Scheduler, ok bool), incidents func() (open, all int)) {
	t.Helper()
	if err := database.Connect(":memory:"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { database.Close() })
	setThreshold(t, 3)
	svc = &models.Service{ID: "api", Name: "결제 API", Type: models.ServiceTypeHTTP, IsActive: true, URL: "https://api.example.com", Interval: 60, Timeout: 5000}
	if err := database.NewServiceRepository().Create(svc); err != nil {
		t.Fatal(err)
	}
	check = func(s *Scheduler, ok bool) {
		r := &CheckResult{Status: models.CheckStatusFailure, StatusCode: 503, CheckedAt: time.Now()}
		if ok {
			r.Status, r.StatusCode = models.CheckStatusSuccess, 200
		}
		s.record(svc, r)
	}
	incidents = func() (open, all int) {
		if err := database.DB.QueryRow(`SELECT COUNT(*) - COUNT(resolved_at), COUNT(*) FROM incidents`).Scan(&open, &all); err != nil {
			t.Fatal(err)
		}
		return open, all
	}
	return svc, check, incidents
}

func setThreshold(t *testing.T, n int) {
	t.Helper()
	if config.Get() == nil {
		if _, err := config.Load(""); err != nil {
			t.Fatal(err)
		}
	}
	prev := config.Get().Alerts.ConsecutiveFailures
	config.Get().Alerts.ConsecutiveFailures = n
	t.Cleanup(func() { config.Get().Alerts.ConsecutiveFailures = prev })
}

// Whether an incident is open is read from the database, not from the failures this process counted.
func TestIncidentOutlivesTheFailureCount(t *testing.T) {
	want := func(t *testing.T, incidents func() (int, int), open, all int) {
		t.Helper()
		if o, a := incidents(); o != open || a != all {
			t.Fatalf("incidents open=%d all=%d, want open=%d all=%d", o, a, open, all)
		}
	}
	fail := func(check func(*Scheduler, bool), s *Scheduler, times int) {
		for range times {
			check(s, false)
		}
	}

	t.Run("recovered before the threshold after a restart", func(t *testing.T) {
		_, check, incidents := incidentFixture(t)
		fail(check, NewScheduler(), 3)
		want(t, incidents, 1, 1)
		restarted := NewScheduler()
		fail(check, restarted, 1)
		check(restarted, true)
		want(t, incidents, 0, 1)
	})
	t.Run("still failing after a restart", func(t *testing.T) {
		_, check, incidents := incidentFixture(t)
		fail(check, NewScheduler(), 3)
		fail(check, NewScheduler(), 4)
		want(t, incidents, 1, 1)
	})
	t.Run("threshold lowered below the count", func(t *testing.T) {
		_, check, incidents := incidentFixture(t)
		s := NewScheduler()
		fail(check, s, 2)
		want(t, incidents, 0, 0)
		setThreshold(t, 1)
		fail(check, s, 1)
		want(t, incidents, 1, 1)
	})
	t.Run("threshold raised while open", func(t *testing.T) {
		_, check, incidents := incidentFixture(t)
		s := NewScheduler()
		fail(check, s, 3)
		setThreshold(t, 5)
		fail(check, s, 1)
		check(s, true)
		want(t, incidents, 0, 1)
		// Nothing was open, so a success leaves no recovery log.
		check(s, true)
		var logs int
		database.DB.QueryRow(`SELECT COUNT(*) FROM logs WHERE message = 'Service recovered'`).Scan(&logs)
		if logs != 1 {
			t.Fatalf("recovery logs = %d, want 1", logs)
		}
	})
}

// Incidents an older version left open end at the first success after they started, not now.
func TestStartClosesIncidentsLeftOpen(t *testing.T) {
	svc, _, _ := incidentFixture(t)
	metrics, repo := database.NewMetricRepository(), database.NewIncidentRepository()
	now := time.Now().Truncate(time.Second)
	at := func(ago time.Duration, status models.CheckStatus) {
		t.Helper()
		if err := metrics.Create(&models.Metric{ServiceID: svc.ID, Status: status, CheckedAt: now.Add(-ago)}); err != nil {
			t.Fatal(err)
		}
	}
	open := func(ago time.Duration) int64 {
		t.Helper()
		in := &models.Incident{ServiceID: svc.ID, Type: models.IncidentTypeDown, StartedAt: now.Add(-ago)}
		if err := repo.Create(in); err != nil {
			t.Fatal(err)
		}
		return in.ID
	}
	// The checks around the first are already deleted; only their hours are left.
	old := open(20 * 24 * time.Hour)
	at(20*24*time.Hour-3*time.Hour, models.CheckStatusSuccess)
	if _, err := database.DB.Exec(`DELETE FROM metrics`); err != nil {
		t.Fatal(err)
	}
	at(6*time.Hour, models.CheckStatusSuccess)
	left := open(5 * time.Hour)
	at(5*time.Hour-time.Minute, models.CheckStatusFailure)
	at(4*time.Hour, models.CheckStatusSuccess)
	at(3*time.Hour, models.CheckStatusSuccess)
	ongoing := open(time.Hour)
	at(time.Minute, models.CheckStatusFailure)

	if err := repo.CloseRecovered(); err != nil {
		t.Fatal(err)
	}
	resolved := func(id int64) *time.Time {
		t.Helper()
		var v *time.Time
		if err := database.DB.QueryRow(`SELECT resolved_at FROM incidents WHERE id = ?`, id).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	if got := resolved(left); got == nil || !got.Equal(now.Add(-4*time.Hour)) {
		t.Errorf("left open: resolved_at = %v, want the first success %v", got, now.Add(-4*time.Hour))
	}
	success := now.Add(-20*24*time.Hour + 3*time.Hour)
	if got := resolved(old); got == nil || got.After(success) || success.Sub(*got) >= time.Hour {
		t.Errorf("checks deleted: resolved_at = %v, want the hour of %v", got, success)
	}
	if got := resolved(ongoing); got != nil {
		t.Errorf("no success yet: resolved_at = %v, want open", got)
	}
}
