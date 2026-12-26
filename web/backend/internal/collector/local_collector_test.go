package collector

import (
	"testing"

	"github.com/shirou/gopsutil/v3/mem"
	gopsnet "github.com/shirou/gopsutil/v3/net"
)

func TestMemoryUsedIsTotalMinusAvailable(t *testing.T) {
	const gib = 1024 * 1024 * 1024
	used, percent := memoryUsed(&mem.VirtualMemoryStat{Total: 8 * gib, Available: 6 * gib, Used: 3 * gib, UsedPercent: 37.5})
	if used != 2*gib || percent != 25 {
		t.Fatalf("used=%d percent=%v, want 2 GiB 25", used, percent)
	}
}

func TestNetworkTotalsLeaveOutLoopback(t *testing.T) {
	received, sent := networkTotals([]gopsnet.IOCountersStat{
		{Name: "lo", BytesRecv: 1000, BytesSent: 1000},
		{Name: "eth0", BytesRecv: 500, BytesSent: 700},
		{Name: "eth1", BytesRecv: 100, BytesSent: 300},
	}, nil)
	if received != 600 || sent != 1000 {
		t.Fatalf("received=%d sent=%d, want 600 1000", received, sent)
	}
}
