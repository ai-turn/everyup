package rejection

import (
	"fmt"
	"testing"
	"time"
)

func TestUnidentifiedIsMergedBoundedAndExpires(t *testing.T) {
	Reset()
	clock := time.Now()
	now = func() time.Time { return clock }
	t.Cleanup(func() { now = time.Now; Reset() })

	for i := 0; i < 5; i++ {
		RecordUnidentified("10.0.0.12", ReasonInvalidKey)
	}
	if got := ListUnidentified(); len(got) != 1 {
		t.Fatalf("one source must be one row, got %d", len(got))
	}
	for i := 0; i < MaxUnidentified+20; i++ {
		clock = clock.Add(time.Second)
		RecordUnidentified(fmt.Sprintf("10.1.0.%d", i), ReasonMissingKey)
	}
	got := ListUnidentified()
	if len(got) != MaxUnidentified || got[0].Source != fmt.Sprintf("10.1.0.%d", MaxUnidentified+19) {
		t.Fatalf("want the %d newest, got %d starting at %s", MaxUnidentified, len(got), got[0].Source)
	}
	clock = clock.Add(UnidentifiedTTL + time.Second)
	if got := ListUnidentified(); len(got) != 0 {
		t.Fatalf("expired rows remain: %d", len(got))
	}
}

func TestKnownKeepsTheLastPerSignal(t *testing.T) {
	Reset()
	t.Cleanup(Reset)
	app := Owner{"direct", "a"}
	Record(app, "logs", ReasonJSON)
	Record(app, "logs", ReasonSignalOff)
	Record(app, "traces", ReasonJSON)
	if got := List(app); len(got) != 2 || got[0].Reason != ReasonSignalOff {
		t.Fatalf("unexpected list: %+v", got)
	}
	ClearReason(app, ReasonSignalOff, "logs", "traces")
	if got := List(app); len(got) != 1 || got[0].Signal != "traces" {
		t.Fatalf("only the enabled signal's refusal goes: %+v", got)
	}
	Clear(app, "traces")
	if got := List(app); len(got) != 0 {
		t.Fatalf("accepted data must clear the refusal: %+v", got)
	}
}
