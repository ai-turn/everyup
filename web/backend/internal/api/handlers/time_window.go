package handlers

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"

	"github.com/aiturn/everyup/internal/config"
)

// timeWindow is the time a screen looks at: from and to (RFC 3339), or a range that ends at to or now.
type timeWindow struct {
	From time.Time // zero: from the first record on
	To   time.Time // zero: until now
}

// readWindow reads the request's window. from and to win over range; without any of them the window is
// the last fallback, or everything when that is 0.
func readWindow(c *fiber.Ctx, fallback time.Duration) (w timeWindow, err error) {
	if w.From, err = queryTime(c, "from"); err != nil {
		return w, err
	}
	if w.To, err = queryTime(c, "to"); err != nil {
		return w, err
	}
	length := fallback
	if raw := c.Query("range"); raw != "" {
		if length, err = parseRange(raw); err != nil {
			return w, err
		}
	}
	if w.From.IsZero() && length > 0 {
		w.From = w.end().Add(-length)
	}
	if !w.From.IsZero() && !w.From.Before(w.end()) {
		return w, fmt.Errorf("to must be after from")
	}
	return w, nil
}

// CheckWindow refuses a request whose window cannot be read, so that a handler behind it can use windowOf.
func CheckWindow(c *fiber.Ctx) error {
	_, err := readWindow(c, 0)
	if err == nil {
		_, err = seriesWindow(c, timeWindow{})
	}
	if err != nil {
		return agentBadRequest(c, ErrCodeValidation, err.Error())
	}
	return c.Next()
}

// windowOf is the window of a request that passed CheckWindow.
func windowOf(c *fiber.Ctx, fallback time.Duration) timeWindow {
	w, _ := readWindow(c, fallback)
	return w
}

// seriesWindow is the window of the trends when only a part of it is counted (seriesFrom, seriesTo).
func seriesWindow(c *fiber.Ctx, counted timeWindow) (w timeWindow, err error) {
	if w.From, err = queryTime(c, "seriesFrom"); err != nil {
		return w, err
	}
	if w.To, err = queryTime(c, "seriesTo"); err != nil {
		return w, err
	}
	if w.From.IsZero() {
		return counted, nil
	}
	if !w.From.Before(w.end()) {
		return w, fmt.Errorf("seriesTo must be after seriesFrom")
	}
	return w, nil
}

func queryTime(c *fiber.Ctx, name string) (time.Time, error) {
	raw := c.Query(name)
	if raw == "" {
		return time.Time{}, nil
	}
	t, err := time.Parse(time.RFC3339Nano, raw)
	if err != nil {
		return t, fmt.Errorf("%s must be an RFC 3339 time", name)
	}
	return t.UTC(), nil // stored times are compared as text
}

// parseRange reads a length such as 15m, 6h or 7d.
func parseRange(raw string) (time.Duration, error) {
	length, err := time.ParseDuration(raw)
	if days, found := strings.CutSuffix(raw, "d"); found {
		var n int
		n, err = strconv.Atoi(days)
		length = time.Duration(min(n, 3660)) * 24 * time.Hour
	}
	if err != nil || length <= 0 {
		return 0, fmt.Errorf("range must be a length such as 6h or 7d")
	}
	return length, nil
}

// end is a moment past now for a window without an end. A record written in the same clock tick is stored
// with a longer text ("... m=+1.2"), which sorts after the text of now and would be left out.
func (w timeWindow) end() time.Time {
	if w.To.IsZero() {
		return time.Now().UTC().Add(time.Millisecond)
	}
	return w.To
}

// steps are the lengths a chart's window is divided into. From one to the next is at most double, and all
// divide a day, so that the same time last week falls on the same steps.
var steps = []time.Duration{10 * time.Second, 15 * time.Second, 20 * time.Second, 30 * time.Second,
	time.Minute, 2 * time.Minute, 3 * time.Minute, 5 * time.Minute, 10 * time.Minute, 20 * time.Minute, 30 * time.Minute,
	time.Hour, 2 * time.Hour, 3 * time.Hour, 4 * time.Hour, 6 * time.Hour, 12 * time.Hour, 24 * time.Hour}

// step is the shortest of the steps with fewer than most in the window.
func (w timeWindow) step(most int) time.Duration {
	if w.From.IsZero() {
		return steps[len(steps)-1]
	}
	length := w.end().Sub(w.From)
	for _, step := range steps {
		if length < time.Duration(most)*step {
			return step
		}
	}
	day := 24 * time.Hour
	return (length/(time.Duration(most)*day) + 1) * day
}

// barStep makes 30 to 60 bars of a window from 5 minutes on.
// ponytail: bucketMins is what a caller sent that chose the length itself; drop it when no screen does.
func (w timeWindow) barStep(c *fiber.Ctx) time.Duration {
	if mins, _ := strconv.Atoi(c.Query("bucketMins")); mins > 0 {
		return time.Duration(min(mins, 7*24*60)) * time.Minute
	}
	return w.step(60)
}

// lineStep makes up to 90 points. Checks and server usage are measured about once a minute.
func (w timeWindow) lineStep() time.Duration { return max(w.step(90), time.Minute) }

// sampleStep makes up to 180 steps, for a line that keeps the lowest and highest value of each.
func (w timeWindow) sampleStep() time.Duration { return max(w.step(180), time.Minute) }

// usageLineStep makes up to 90 points of a container list's line. A step holds a sample of every Docker
// Collector: one of before 2027-01 measures once in 2 minutes.
func (w timeWindow) usageLineStep(hourly bool) time.Duration {
	if hourly {
		return max(w.step(90), time.Hour)
	}
	return max(w.step(90), 3*time.Minute)
}

// hourly reports whether the charts of servers and containers must read the hours, and in which steps:
// when the window is longer than a week, or starts before what is stored by the minute.
func (w timeWindow) hourly(retention func(config.RetentionConfig) string) (step time.Duration, ok bool) {
	const week = 7 * 24 * time.Hour
	if w.end().Sub(w.From) <= week+windowSlack && w.within(week, retention) {
		return 0, false
	}
	return w.hourStep(), true
}

const windowSlack = time.Hour // a window that ends now is read a little later

// within reports whether the window starts within what is stored by the minute.
func (w timeWindow) within(kept time.Duration, retention func(config.RetentionConfig) string) bool {
	if cfg := config.Get(); cfg != nil {
		if set := config.GetRetentionDuration(retention(cfg.Retention)); set > 0 { // 0: the default
			kept = set
		}
	}
	return time.Since(w.From) <= kept+windowSlack
}

func (w timeWindow) hourStep() time.Duration { return max(w.step(400), time.Hour) }

func stepSeconds(step time.Duration) int { return int(step / time.Second) }
