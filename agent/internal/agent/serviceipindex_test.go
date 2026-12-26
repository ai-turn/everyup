package agent

import (
	"testing"
	"time"
)

func TestServiceIPIndexRefreshReadsOncePerWave(t *testing.T) {
	reads := 0
	index := newServiceIPIndex()
	index.load = func() (map[string]string, map[string]bool, error) {
		reads++
		return map[string]string{"10.0.0.7": "shop/api"}, map[string]bool{"10.0.0.9": true}, nil
	}
	before := time.Now().Add(-time.Second)
	for range 3 { // requests that were already waiting share one read
		if err := index.Refresh(before); err != nil {
			t.Fatal(err)
		}
	}
	if name, ok := index.ServiceNameByIP("10.0.0.7"); !ok || name != "shop/api" || !index.IsObserverIP("10.0.0.9") || reads != 1 {
		t.Fatalf("name=%q ok=%v reads=%d", name, ok, reads)
	}
	if err := index.Refresh(time.Now().Add(time.Second)); err != nil || reads != 2 {
		t.Fatalf("a later request must read again: reads=%d err=%v", reads, err)
	}
}
