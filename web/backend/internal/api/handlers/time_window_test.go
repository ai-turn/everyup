package handlers

import (
	"testing"
	"time"
)

func TestWindowSteps(t *testing.T) {
	to := time.Now().UTC()
	for length := 5 * time.Minute; length <= 14*24*time.Hour; length += length / 50 {
		w := timeWindow{From: to.Add(-length), To: to}
		if bars := float64(length) / float64(w.step(60)); bars < 30 || bars >= 60 {
			t.Errorf("%v has %.1f bars of %v", length, bars, w.step(60))
		}
	}
	for i, step := range steps {
		if 24*time.Hour%step != 0 || i > 0 && step > 2*steps[i-1] {
			t.Errorf("step %v", step)
		}
	}
	if step := (timeWindow{From: to.AddDate(-10, 0, 0), To: to}).step(60); step%(24*time.Hour) != 0 || step < 60*24*time.Hour {
		t.Errorf("ten years in steps of %v", step)
	}
}
