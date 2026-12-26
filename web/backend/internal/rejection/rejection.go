// Package rejection remembers why OTLP senders were refused, so that the connection screens can say
// what to fix. It lives in memory only: senders keep sending, so it fills again after a restart.
//
// Never pass a received key, or any part of one, to this package.
package rejection

import (
	"sort"
	"sync"
	"time"
)

type Reason string

const (
	ReasonJSON        Reason = "json"         // OTLP/JSON instead of protobuf
	ReasonUnreadable  Reason = "unreadable"   // neither protobuf nor JSON, or a broken/unsupported compression
	ReasonTooLarge    Reason = "too_large"    // over the body limit
	ReasonSignalOff   Reason = "signal_off"   // the app is not set to accept this signal
	ReasonMetricsOnly Reason = "metrics_only" // an infrastructure key sent logs or traces
	ReasonInactive    Reason = "inactive"     // the connection was stopped
	ReasonReissuedKey Reason = "reissued_key" // a server-log app still sends with its key from before
	ReasonInvalidKey  Reason = "invalid_key"
	ReasonMissingKey  Reason = "missing_key"
)

// Rejection is the last refusal of one signal of one known target.
type Rejection struct {
	Signal string    `json:"signal"`
	Reason Reason    `json:"reason"`
	At     time.Time `json:"at"`
}

// Unidentified is the last refusal of one address whose target is not known. For admins only.
type Unidentified struct {
	Source string    `json:"source"`
	Reason Reason    `json:"reason"`
	At     time.Time `json:"at"`
}

// Anyone can reach the ingest endpoints, so what an unknown sender can store is bounded.
const (
	MaxUnidentified = 50
	UnidentifiedTTL = 10 * time.Minute
)

// Owner names a known target the way signal_receipts does.
type Owner struct{ Kind, ID string }

var (
	mu           sync.Mutex
	known        = map[Owner]map[string]Rejection{}
	unidentified = map[string]Unidentified{}
	now          = time.Now
)

func Record(owner Owner, signal string, reason Reason) {
	mu.Lock()
	defer mu.Unlock()
	if known[owner] == nil {
		known[owner] = map[string]Rejection{}
	}
	known[owner][signal] = Rejection{Signal: signal, Reason: reason, At: now()}
}

func RecordUnidentified(source string, reason Reason) {
	mu.Lock()
	defer mu.Unlock()
	unidentified[source] = Unidentified{Source: source, Reason: reason, At: now()}
	prune()
}

func prune() {
	oldest := ""
	for source, item := range unidentified {
		if now().Sub(item.At) > UnidentifiedTTL {
			delete(unidentified, source)
		} else if oldest == "" || item.At.Before(unidentified[oldest].At) {
			oldest = source
		}
	}
	if len(unidentified) > MaxUnidentified {
		delete(unidentified, oldest)
	}
}

// Clear forgets the refusal of one signal: its data was accepted.
func Clear(owner Owner, signal string) {
	mu.Lock()
	defer mu.Unlock()
	delete(known[owner], signal)
}

// ClearReason forgets refusals whose cause was changed on our side (signal turned on, key reissued).
func ClearReason(owner Owner, reason Reason, signals ...string) {
	mu.Lock()
	defer mu.Unlock()
	for _, signal := range signals {
		if known[owner][signal].Reason == reason {
			delete(known[owner], signal)
		}
	}
}

// Forget drops everything about a target: it was deleted or its key was reissued.
func Forget(owner Owner) {
	mu.Lock()
	defer mu.Unlock()
	delete(known, owner)
}

func List(owner Owner) []Rejection {
	mu.Lock()
	defer mu.Unlock()
	out := make([]Rejection, 0, len(known[owner]))
	for _, item := range known[owner] {
		out = append(out, item)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Signal < out[j].Signal })
	return out
}

// ListUnidentified returns the refusals of unknown senders, newest first.
func ListUnidentified() []Unidentified {
	mu.Lock()
	defer mu.Unlock()
	prune()
	out := make([]Unidentified, 0, len(unidentified))
	for _, item := range unidentified {
		out = append(out, item)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].At.After(out[j].At) })
	return out
}

// Reset empties the store. For tests, which share it across databases.
func Reset() {
	mu.Lock()
	defer mu.Unlock()
	known, unidentified = map[Owner]map[string]Rejection{}, map[string]Unidentified{}
}
