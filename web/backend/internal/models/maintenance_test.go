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
