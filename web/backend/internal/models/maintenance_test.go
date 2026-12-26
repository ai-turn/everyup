package models

import (
	"testing"
	"time"
)

func TestWeeklyMaintenanceOccurrences(t *testing.T) {
	seoul, _ := time.LoadLocation("Asia/Seoul")
	created := time.Date(2026, 11, 1, 0, 0, 0, 0, seoul)
	// Sundays 23:30 to 00:30 crosses midnight; Wednesdays too.
	w := MaintenanceWindow{Repeat: MaintenanceRepeatWeekly, Weekdays: []int{0, 3}, StartTime: "23:30", EndTime: "00:30", Timezone: "Asia/Seoul", CreatedAt: created}

	// Monday 2026-11-30 00:10 KST is inside Sunday's run.
	at := time.Date(2026, 11, 30, 0, 10, 0, 0, seoul)
	o := w.ActiveAt(at.UTC())
	if o == nil || !o.Start.Equal(time.Date(2026, 11, 29, 23, 30, 0, 0, seoul)) || !o.End.Equal(time.Date(2026, 11, 30, 0, 30, 0, 0, seoul)) {
		t.Fatalf("active at Monday 00:10 = %+v", o)
	}
	if w.ActiveAt(time.Date(2026, 11, 30, 0, 30, 0, 0, seoul)) != nil {
		t.Fatal("the end is exclusive")
	}
	next := w.Next(time.Date(2026, 11, 30, 12, 0, 0, 0, seoul))
	if next == nil || !next.Start.Equal(time.Date(2026, 12, 2, 23, 30, 0, 0, seoul)) {
		t.Fatalf("next after Monday noon = %+v", next)
	}
	// Two runs a week since creation, none before it.
	runs := w.Occurrences(created.AddDate(0, 0, -14), time.Date(2026, 11, 15, 0, 0, 0, 0, seoul))
	if len(runs) != 4 {
		t.Fatalf("runs Nov 1-14 = %d, want 4: %+v", len(runs), runs)
	}
}

func TestMaintenanceValidateAndCovers(t *testing.T) {
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	past, later := now.Add(-2*time.Hour), now.Add(-time.Hour)
	bad := []MaintenanceWindow{
		{Name: " ", MonitorIDs: []string{"m"}, Repeat: "once", Timezone: "UTC"},
		{Name: "x", Repeat: "once", Timezone: "UTC"},
		{Name: "x", MonitorIDs: []string{"m"}, Repeat: "once", StartsAt: &past, EndsAt: &later, Timezone: "UTC"},
		{Name: "x", MonitorIDs: []string{"m"}, Repeat: "weekly", Weekdays: []int{7}, StartTime: "03:00", EndTime: "04:00", Timezone: "UTC"},
		{Name: "x", MonitorIDs: []string{"m"}, Repeat: "weekly", Weekdays: []int{1}, StartTime: "3:00", EndTime: "04:00", Timezone: "UTC"},
		{Name: "x", MonitorIDs: []string{"m"}, Repeat: "weekly", Weekdays: []int{1}, StartTime: "03:00", EndTime: "04:00", Timezone: "Mars/Base"},
	}
	for i, w := range bad {
		if err := w.Validate(now); err == nil {
			t.Errorf("case %d validated", i)
		}
	}
	ok := MaintenanceWindow{Name: " 주간 재시작 ", ServerIDs: []string{"srv"}, Repeat: "weekly", Weekdays: []int{0, 0}, StartTime: "03:00", EndTime: "03:30", Timezone: "Asia/Seoul"}
	if err := ok.Validate(now); err != nil || ok.Name != "주간 재시작" || len(ok.Weekdays) != 1 {
		t.Fatalf("valid weekly: %v %+v", err, ok)
	}
	// A server target covers monitors added to that server later; nothing else.
	if !ok.Covers("any-monitor", "srv") || ok.Covers("any-monitor", "other") || ok.Covers("m", "") {
		t.Fatal("covers")
	}
}

// StartsAt and EndsAt bound a weekly window: runs outside are gone, runs across are cut.
func TestWeeklyMaintenanceBounds(t *testing.T) {
	day := func(d, h, m int) time.Time { return time.Date(2026, 12, d, h, m, 0, 0, time.UTC) }
	// Sundays 02:00-04:00: December 6, 13, 20, 27.
	w := MaintenanceWindow{ID: "w", Repeat: MaintenanceRepeatWeekly, Weekdays: []int{0}, StartTime: "02:00", EndTime: "04:00", Timezone: "UTC", CreatedAt: day(1, 0, 0)}
	from, to := day(13, 3, 0), day(20, 2, 30)
	w.StartsAt, w.EndsAt = &from, &to
	runs := w.Occurrences(day(1, 0, 0), day(31, 0, 0))
	if len(runs) != 2 || !runs[0].Start.Equal(from) || !runs[0].End.Equal(day(13, 4, 0)) || !runs[1].Start.Equal(day(20, 2, 0)) || !runs[1].End.Equal(to) {
		t.Fatalf("runs = %+v", runs)
	}
	if last := w.LastRun(day(31, 0, 0)); last == nil || !last.End.Equal(to) {
		t.Fatalf("last run = %+v", last)
	}
	if w.Next(to) != nil || w.ActiveAt(to) != nil || !w.Ended(to) {
		t.Fatal("goes on after its end")
	}

	w.StartsAt, w.EndsAt = nil, nil
	if _, _, ok := w.End(day(20, 5, 0), "n"); ok {
		t.Fatal("ended a window that is not running")
	}
	ended, next, ok := w.End(to, "n")
	if !ok || ended.ID != "w" || ended.LastRun(day(31, 0, 0)).End != to || next.ID != "n" || next.LastRun(day(20, 5, 0)) != nil {
		t.Fatalf("end: %+v %+v", ended, next)
	}
	if o := next.Next(to); o == nil || !o.Start.Equal(day(27, 2, 0)) || !o.End.Equal(day(27, 4, 0)) {
		t.Fatalf("next run = %+v", o)
	}
}

// A run that starts exactly at the end of the asked span has started: a coarse clock reads the same time
// for saving a window and listing it.
func TestMaintenanceStartingNow(t *testing.T) {
	now := time.Date(2026, 12, 6, 0, 0, 0, 0, time.UTC) // a Sunday
	end := now.Add(time.Hour)
	for name, w := range map[string]MaintenanceWindow{
		"once":            {Repeat: MaintenanceRepeatOnce, StartsAt: &now, EndsAt: &end, Timezone: "UTC"},
		"weekly midnight": {Repeat: MaintenanceRepeatWeekly, Weekdays: []int{0}, StartTime: "00:00", EndTime: "01:00", Timezone: "UTC"},
		"weekly cut":      {Repeat: MaintenanceRepeatWeekly, Weekdays: []int{6}, StartTime: "23:00", EndTime: "01:00", Timezone: "UTC", StartsAt: &now},
	} {
		runs := w.Occurrences(now.AddDate(0, 0, -1), now)
		if len(runs) != 1 || !runs[0].Start.Equal(now) || !runs[0].End.Equal(end) {
			t.Errorf("%s: runs = %+v", name, runs)
		}
		if last := w.LastRun(now); last == nil || !last.Start.Equal(now) {
			t.Errorf("%s: last run = %+v", name, last)
		}
		// Ended the moment it started: no run.
		w.StartsAt, w.EndsAt = &now, &now
		if runs := w.Occurrences(now.AddDate(0, 0, -1), now); len(runs) != 0 {
			t.Errorf("%s: empty run listed: %+v", name, runs)
		}
	}
}
