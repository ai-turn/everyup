package handlers

import "time"

// SetClock pins the handlers' clock for an external test and returns the restore func.
func SetClock(now func() time.Time) (restore func()) {
	prev := clock
	clock = now
	return func() { clock = prev }
}
