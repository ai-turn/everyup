package checker

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

func TestPushDue(t *testing.T) {
	base := time.Date(2026, 11, 30, 3, 0, 0, 0, time.UTC)
	at := func(d time.Duration) *time.Time { v := base.Add(d); return &v }
	svc := func(lastPush *time.Time) *models.Service {
		return &models.Service{Interval: 3600, GracePeriod: 600, UpdatedAt: base.Add(-48 * time.Hour), LastPushAt: lastPush}
	}
	started := base.Add(-72 * time.Hour)
	cases := []struct {
		name       string
		svc        *models.Service
		lastResult *time.Time
		started    time.Time
		want       time.Time
	}{
		{"interval plus grace after the last signal", svc(at(0)), at(0), started, base.Add(70 * time.Minute)},
		{"one interval after a recorded miss", svc(at(0)), at(70 * time.Minute), started, base.Add(130 * time.Minute)},
		{"never signalled waits from the last save", svc(nil), nil, started, base.Add(-48*time.Hour + 70*time.Minute)},
		{"a restart starts the wait again", svc(at(0)), at(0), base.Add(5 * time.Hour), base.Add(5*time.Hour + 70*time.Minute)},
	}
	for _, tc := range cases {
		if got := pushDue(tc.svc, tc.lastResult, tc.started); !got.Equal(tc.want) {
			t.Errorf("%s: due %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestMissedPushWaitsForFirstSignal(t *testing.T) {
	// Long past interval + grace, yet no signal has ever arrived: stay pending, record nothing.
	svc := &models.Service{Interval: 60, GracePeriod: 0, UpdatedAt: time.Now().Add(-24 * time.Hour)}
	if got := (&Scheduler{}).missedPush(svc, time.Now()); got != nil {
		t.Fatalf("never-signalled monitor recorded %q, want no result", got.ErrorMessage)
	}
}
