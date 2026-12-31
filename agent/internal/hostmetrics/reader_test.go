package hostmetrics

import (
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestReadCPUSample(t *testing.T) {
	path := filepath.Join(t.TempDir(), "stat")
	if err := os.WriteFile(path, []byte("cpu  10 0 30 60 5 0 0 0 7 0\n"), 0o644); err != nil {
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

// Every server receives 1 MiB and sends 2 MiB; the interfaces on top of the hardware repeat it.
func TestNetThroughputCountsHostTrafficOnce(t *testing.T) {
	for _, tc := range []struct {
		name  string
		paths []string
	}{
		{"one adapter and Docker", []string{"eth0/device", "docker0/bridge", "veth1/master", "lo/x"}},
		{"bond, bridge and VLAN", []string{"nic0/device", "nic0/master", "bond0/lower_nic0", "bond0/master", "br0/bridge", "br0/lower_bond0", "br0.10/lower_br0"}},
		{"Azure accelerated networking", []string{"eth0/device", "eth0/lower_vf", "vf/device", "vf/master/device"}},
		{"no hardware", []string{"eth0/x", "docker0/bridge", "veth1/master", "tun0/tun_flags", "lo/x"}},
	} {
		root := t.TempDir()
		dir := filepath.Join(root, "sys", "class", "net")
		names := map[string]bool{}
		for _, path := range tc.paths {
			if err := os.MkdirAll(filepath.Join(dir, filepath.FromSlash(path)), 0o755); err != nil {
				t.Fatal(err)
			}
			names[strings.Split(path, "/")[0]] = true
		}
		write := func(rx, tx int) {
			for name := range names {
				stats := filepath.Join(dir, name, "statistics")
				if err := os.MkdirAll(stats, 0o755); err != nil {
					t.Fatal(err)
				}
				_ = os.WriteFile(filepath.Join(stats, "rx_bytes"), []byte(strconv.Itoa(rx)+"\n"), 0o644)
				_ = os.WriteFile(filepath.Join(stats, "tx_bytes"), []byte(strconv.Itoa(tx)+"\n"), 0o644)
			}
		}
		reader := New(root, "")
		write(5000, 5000)
		if in, out := reader.netThroughput(); in != nil || out != nil {
			t.Fatalf("%s: a rate without a baseline: %v %v", tc.name, *in, *out)
		}
		write(5000+(1<<20), 5000+(2<<20))
		reader.lastNetAt = time.Now().Add(-time.Second)
		in, out := reader.netThroughput()
		if in == nil || out == nil || math.Abs(*in-1) > 0.1 || math.Abs(*out-2) > 0.2 {
			t.Fatalf("%s: in=%v out=%v, want about 1 and 2", tc.name, in, out)
		}
	}
}

func TestNetThroughputIsUnknownWithoutHostInterfaces(t *testing.T) {
	reader := New(t.TempDir(), "")
	reader.netThroughput()
	if in, out := reader.netThroughput(); in != nil || out != nil {
		t.Fatalf("in=%v out=%v, want nil", *in, *out)
	}
}

// The same numbers as df: 100 GiB with 5 GiB reserved for root, 38 GiB used, 57 GiB available.
func TestDiskUsageMatchesDf(t *testing.T) {
	const gib = 1024 * 1024 * 1024 / 4096
	disk := newDisk(100*gib, 62*gib, 57*gib, 4096)
	if disk.Percent() != 40 || disk.Total != 100*bytesPerGiB || disk.Used != 38*bytesPerGiB {
		t.Fatalf("%+v (%v%%), want 40%%, 100 and 38 GiB", disk, disk.Percent())
	}
	if pct := newDisk(0, 0, 0, 4096).Percent(); pct != 0 {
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
