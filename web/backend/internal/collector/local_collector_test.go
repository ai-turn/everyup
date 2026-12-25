package collector

import (
	"testing"

	gopsnet "github.com/shirou/gopsutil/v3/net"
)

func TestNetworkTotalsLeaveOutLoopback(t *testing.T) {
	received, sent := networkTotals([]gopsnet.IOCountersStat{
		{Name: "lo", BytesRecv: 1000, BytesSent: 1000},
		{Name: "eth0", BytesRecv: 500, BytesSent: 700},
		{Name: "eth1", BytesRecv: 100, BytesSent: 300},
	})
	if received != 600 || sent != 1000 {
		t.Fatalf("received=%d sent=%d, want 600 1000", received, sent)
	}
}
