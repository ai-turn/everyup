package models

import (
	"fmt"
	"slices"
	"strings"
	"time"
	_ "time/tzdata" // weekly windows name an IANA zone; slim images have no zoneinfo
)

const (
	MaintenanceRepeatOnce   = "once"
	MaintenanceRepeatWeekly = "weekly"
)

// MaintenanceWindow is a time when its targets are expected to be down (점검 시간). A server target
// covers every uptime monitor on that server, including ones added later.
//
// A one-time window runs StartsAt..EndsAt. A weekly window runs StartTime..EndTime (HH:MM in Timezone)
// on each of Weekdays (0 = Sunday) until deleted; an end at or before the start ends the next day.
type MaintenanceWindow struct {
	ID               string     `json:"id"`
	Name             string     `json:"name"`
	ServerIDs        []string   `json:"serverIds"`
	MonitorIDs       []string   `json:"monitorIds"`
	Repeat           string     `json:"repeat"`
	StartsAt         *time.Time `json:"startsAt,omitempty"`
	EndsAt           *time.Time `json:"endsAt,omitempty"`
	Weekdays         []int      `json:"weekdays"`
	StartTime        string     `json:"startTime,omitempty"`
	EndTime          string     `json:"endTime,omitempty"`
	Timezone         string     `json:"timezone"`
	SuppressAlerts   bool       `json:"suppressAlerts"`
	ShowOnStatusPage bool       `json:"showOnStatusPage"`
	CreatedAt        time.Time  `json:"createdAt"`
	UpdatedAt        time.Time  `json:"updatedAt"`
}

// MaintenanceOccurrence is one run of a window.
type MaintenanceOccurrence struct {
	Start time.Time `json:"startsAt"`
	End   time.Time `json:"endsAt"`
}

// ActiveMaintenance is the window a monitor is in right now, as the monitor list and detail show it.
type ActiveMaintenance struct {
	ID             string    `json:"id"`
	Name           string    `json:"name"`
	StartsAt       time.Time `json:"startsAt"`
	EndsAt         time.Time `json:"endsAt"`
	SuppressAlerts bool      `json:"suppressAlerts"`
}

// PublicMaintenance is what a public status page may show: the name, the time and the display names
// it affects. No IDs, hosts or internal names.
type PublicMaintenance struct {
	Name     string    `json:"name"`
	StartsAt time.Time `json:"startsAt"`
	EndsAt   time.Time `json:"endsAt"`
	Ongoing  bool      `json:"ongoing"`
	Monitors []string  `json:"monitors"`
}

func parseClock(s string) (h, m int, err error) {
	if len(s) != 5 || s[2] != ':' {
		return 0, 0, fmt.Errorf("time must be HH:MM")
	}
	if _, err := fmt.Sscanf(s, "%02d:%02d", &h, &m); err != nil || h > 23 || m > 59 {
		return 0, 0, fmt.Errorf("time must be HH:MM")
	}
	return h, m, nil
}

// Validate checks a window as the API receives it. now bounds a one-time window: one that has already
// ended would hide nothing and could not be undone in the uptime record.
func (w *MaintenanceWindow) Validate(now time.Time) error {
	w.Name = strings.TrimSpace(w.Name)
	if w.Name == "" || len([]rune(w.Name)) > 100 {
		return fmt.Errorf("name is required (100 characters at most)")
	}
	if len(w.ServerIDs)+len(w.MonitorIDs) == 0 {
		return fmt.Errorf("choose at least one server or monitor")
	}
	if _, err := time.LoadLocation(w.Timezone); err != nil || w.Timezone == "" {
		return fmt.Errorf("unknown timezone %q", w.Timezone)
	}
	switch w.Repeat {
	case MaintenanceRepeatOnce:
		if w.StartsAt == nil || w.EndsAt == nil || !w.EndsAt.After(*w.StartsAt) {
			return fmt.Errorf("end must be after start")
		}
		if !w.EndsAt.After(now) {
			return fmt.Errorf("end must be in the future")
		}
		w.Weekdays, w.StartTime, w.EndTime = nil, "", ""
	case MaintenanceRepeatWeekly:
		if len(w.Weekdays) == 0 {
			return fmt.Errorf("choose at least one weekday")
		}
		for _, d := range w.Weekdays {
			if d < 0 || d > 6 {
				return fmt.Errorf("weekday must be 0-6")
			}
		}
		slices.Sort(w.Weekdays)
		w.Weekdays = slices.Compact(w.Weekdays)
		if _, _, err := parseClock(w.StartTime); err != nil {
			return err
		}
		if _, _, err := parseClock(w.EndTime); err != nil {
			return err
		}
		if w.StartTime == w.EndTime {
			return fmt.Errorf("end must differ from start")
		}
		w.StartsAt, w.EndsAt = nil, nil
	default:
		return fmt.Errorf("repeat must be once or weekly")
	}
	return nil
}

// Covers reports whether the window applies to a monitor on the given server.
func (w *MaintenanceWindow) Covers(monitorID, serverID string) bool {
	return slices.Contains(w.MonitorIDs, monitorID) || (serverID != "" && slices.Contains(w.ServerIDs, serverID))
}

// Occurrences lists the runs that overlap [from, to), oldest first. A weekly window has no runs that
// ended before it was created.
func (w *MaintenanceWindow) Occurrences(from, to time.Time) []MaintenanceOccurrence {
	if w.Repeat == MaintenanceRepeatOnce {
		if w.StartsAt == nil || w.EndsAt == nil || !w.EndsAt.After(from) || !w.StartsAt.Before(to) {
			return nil
		}
		return []MaintenanceOccurrence{{Start: *w.StartsAt, End: *w.EndsAt}}
	}
	loc, err := time.LoadLocation(w.Timezone)
	if err != nil {
		return nil
	}
	sh, sm, err1 := parseClock(w.StartTime)
	eh, em, err2 := parseClock(w.EndTime)
	if err1 != nil || err2 != nil {
		return nil
	}
	var out []MaintenanceOccurrence
	// A run can start the day before `from` and cross midnight into it.
	first := from.In(loc).AddDate(0, 0, -1)
	day := time.Date(first.Year(), first.Month(), first.Day(), 0, 0, 0, 0, loc)
	for ; day.Before(to); day = day.AddDate(0, 0, 1) {
		if !slices.Contains(w.Weekdays, int(day.Weekday())) {
			continue
		}
		start := time.Date(day.Year(), day.Month(), day.Day(), sh, sm, 0, 0, loc)
		end := time.Date(day.Year(), day.Month(), day.Day(), eh, em, 0, 0, loc)
		if !end.After(start) {
			end = end.AddDate(0, 0, 1)
		}
		if end.After(from) && start.Before(to) && end.After(w.CreatedAt) {
			out = append(out, MaintenanceOccurrence{Start: start, End: end})
		}
	}
	return out
}

// ActiveAt is the run in progress at t, if any.
func (w *MaintenanceWindow) ActiveAt(t time.Time) *MaintenanceOccurrence {
	for _, o := range w.Occurrences(t.Add(-48*time.Hour), t.Add(time.Second)) {
		if !t.Before(o.Start) && t.Before(o.End) {
			return &o
		}
	}
	return nil
}

// Next is the run in progress at t, else the next one to start; nil when there is none (a one-time
// window that has ended).
func (w *MaintenanceWindow) Next(t time.Time) *MaintenanceOccurrence {
	for _, o := range w.Occurrences(t, t.AddDate(0, 0, 8)) {
		if o.End.After(t) {
			return &o
		}
	}
	return nil
}

// ActiveMaintenanceFor picks the window a monitor is in at now: one that silences alerts wins, then
// the one that ends last.
func ActiveMaintenanceFor(windows []MaintenanceWindow, monitorID, serverID string, now time.Time) *ActiveMaintenance {
	var best *ActiveMaintenance
	for i := range windows {
		w := &windows[i]
		if !w.Covers(monitorID, serverID) {
			continue
		}
		o := w.ActiveAt(now)
		if o == nil {
			continue
		}
		if best == nil || (w.SuppressAlerts && !best.SuppressAlerts) ||
			(w.SuppressAlerts == best.SuppressAlerts && o.End.After(best.EndsAt)) {
			best = &ActiveMaintenance{ID: w.ID, Name: w.Name, StartsAt: o.Start, EndsAt: o.End, SuppressAlerts: w.SuppressAlerts}
		}
	}
	return best
}
