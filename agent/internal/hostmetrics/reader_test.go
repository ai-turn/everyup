package hostmetrics

import (
	"os"
	"path/filepath"
	"testing"
)

func TestReadCPUSample(t *testing.T) {
	path := filepath.Join(t.TempDir(), "stat")
	if err := os.WriteFile(path, []byte("cpu  10 0 30 60 5 0 0 0 0 0\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	sample, err := readCPUSample(path)
	if err != nil {
		t.Fatalf("readCPUSample returned error: %v", err)
	}
	if sample.idle != 65 || sample.total != 105 {
		t.Fatalf("sample = %+v", sample)
	}
}

func TestReadNetSample(t *testing.T) {
	path := filepath.Join(t.TempDir(), "dev")
	content := "Inter-|   Receive                                                |  Transmit\n" +
		" face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n" +
		"    lo: 1000 1 0 0 0 0 0 0 2000 1 0 0 0 0 0 0\n" +
		"  eth0: 500 5 0 0 0 0 0 0 700 7 0 0 0 0 0 0\n" +
		"  eth1: 100 1 0 0 0 0 0 0 300 3 0 0 0 0 0 0\n"
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	sample, err := readNetSample(path)
	if err != nil {
		t.Fatalf("readNetSample returned error: %v", err)
	}
	// lo excluded; eth0+eth1: rx=600, tx=1000.
	if sample.rxBytes != 600 || sample.txBytes != 1000 {
		t.Fatalf("sample = %+v", sample)
	}
}

// The same numbers as df: 100 GiB with 5 GiB reserved for root, 38 GiB used, 57 GiB available.
func TestDiskUsageMatchesDf(t *testing.T) {
	const gib = 1024 * 1024 * 1024 / 4096
	pct, total, used := diskUsage(100*gib, 62*gib, 57*gib, 4096)
	if pct != 40 || total != 100 || used != 38 {
		t.Fatalf("pct=%v total=%v used=%v, want 40 100 38", pct, total, used)
	}
	if pct, _, _ := diskUsage(0, 0, 0, 4096); pct != 0 {
		t.Fatalf("empty filesystem pct = %v", pct)
	}
}

func TestMemoryStatsUseGiB(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "proc"), 0o755); err != nil {
		t.Fatal(err)
	}
	content := "MemTotal:       8388608 kB\nMemAvailable:    6291456 kB\n"
	if err := os.WriteFile(filepath.Join(root, "proc", "meminfo"), []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	pct, total, used, err := New(root, "").memoryStats()
	if err != nil || pct != 25 || total != 8 || used != 2 {
		t.Fatalf("pct=%v total=%v used=%v err=%v, want 25 8 2", pct, total, used, err)
	}
}

func TestReadMemInfo(t *testing.T) {
	path := filepath.Join(t.TempDir(), "meminfo")
	content := "MemTotal:       1000 kB\nMemAvailable:    250 kB\n"
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	total, available, err := readMemInfo(path)
	if err != nil {
		t.Fatalf("readMemInfo returned error: %v", err)
	}
	if total != 1024000 || available != 256000 {
		t.Fatalf("total=%d available=%d", total, available)
	}
}
