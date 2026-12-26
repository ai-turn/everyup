package main

import (
	"os"
	"testing"
	"time"
)

func TestStopAfterKeepsWorkingForTheGrace(t *testing.T) {
	signals := make(chan os.Signal, 1)
	ctx := stopAfter(signals, 200*time.Millisecond)
	signals <- os.Interrupt
	select {
	case <-ctx.Done():
		t.Fatal("stopped before the grace ended")
	case <-time.After(50 * time.Millisecond):
	}
	select {
	case <-ctx.Done():
	case <-time.After(5 * time.Second):
		t.Fatal("did not stop after the grace")
	}
}
