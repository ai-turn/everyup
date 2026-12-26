package hostmetrics

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// EveryUp Web divides its own host's and OpenTelemetry capacities by the same number.
const bytesPerGiB = 1024 * 1024 * 1024

type Snapshot struct {
	CPUPercent    float64
	MemoryPercent float64
	MemTotalGB    float64
	MemUsedGB     float64
	DiskPercent   float64
	DiskTotalGB   float64
	DiskUsedGB    float64
	// nil where the host's interfaces cannot be read.
	NetInMBps  *float64
	NetOutMBps *float64
}

type Reader struct {
	root string

	mu        sync.Mutex
	lastCPU   cpuSample
	seenCPU   bool
	lastNet   map[string]netSample
	lastNetAt time.Time
	diskPath  string
}

type cpuSample struct {
	idle  uint64
	total uint64
}

type netSample struct {
	rxBytes uint64
	txBytes uint64
}

func New(root, diskPath string) *Reader {
	if strings.TrimSpace(root) == "" {
		root = "/hostfs"
	}
	if strings.TrimSpace(diskPath) == "" {
		diskPath = root
	}
	return &Reader{root: strings.TrimRight(root, string(os.PathSeparator)), diskPath: diskPath}
}

func (r *Reader) Snapshot(ctx context.Context) (Snapshot, error) {
	if err := ctx.Err(); err != nil {
		return Snapshot{}, err
	}
	if first := r.takeBaseline(); first {
		// CPU and network are rates: without two readings they would be sent as 0.
		select {
		case <-ctx.Done():
			return Snapshot{}, ctx.Err()
		case <-time.After(baselineWait):
		}
	}
	cpu, err := r.cpuPercent()
	if err != nil {
		return Snapshot{}, err
	}
	memPct, memTotal, memUsed, err := r.memoryStats()
	if err != nil {
		return Snapshot{}, err
	}
	diskPct, diskTotal, diskUsed, err := diskStats(r.diskPath)
	if err != nil {
		return Snapshot{}, err
	}
	netIn, netOut := r.netThroughput()
	return Snapshot{
		CPUPercent:    cpu,
		MemoryPercent: memPct,
		MemTotalGB:    memTotal,
		MemUsedGB:     memUsed,
		DiskPercent:   diskPct,
		DiskTotalGB:   diskTotal,
		DiskUsedGB:    diskUsed,
		NetInMBps:     netIn,
		NetOutMBps:    netOut,
	}, nil
}

// netThroughput returns receive/transmit rates in MB/s since the previous call. The first call only
// takes the baseline. Without an interface to compare, the rate is unknown and not 0.
func (r *Reader) netThroughput() (inMBps, outMBps *float64) {
	current := readNetSamples(filepath.Join(r.root, "sys", "class", "net"))
	now := time.Now()
	r.mu.Lock()
	defer r.mu.Unlock()
	previous, elapsed := r.lastNet, now.Sub(r.lastNetAt).Seconds()
	r.lastNet, r.lastNetAt = current, now

	var received, sent float64
	known := false
	for name, sample := range current {
		before, ok := previous[name]
		// An interface that is new, or whose counters started over, has nothing to compare with.
		if !ok || elapsed <= 0 || sample.rxBytes < before.rxBytes || sample.txBytes < before.txBytes {
			continue
		}
		known = true
		received += float64(sample.rxBytes - before.rxBytes)
		sent += float64(sample.txBytes - before.txBytes)
	}
	if !known {
		return nil, nil
	}
	const bytesPerMB = 1024 * 1024
	received, sent = received/elapsed/bytesPerMB, sent/elapsed/bytesPerMB
	return &received, &sent
}

const baselineWait = time.Second

// takeBaseline reads the counters once before the first snapshot and reports whether it did.
func (r *Reader) takeBaseline() bool {
	r.mu.Lock()
	first := !r.seenCPU
	r.mu.Unlock()
	if first {
		_, _ = r.cpuPercent()
		r.netThroughput()
	}
	return first
}

func (r *Reader) cpuPercent() (float64, error) {
	current, err := readCPUSample(filepath.Join(r.root, "proc", "stat"))
	if err != nil {
		return 0, err
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.seenCPU {
		r.lastCPU = current
		r.seenCPU = true
		return 0, nil
	}
	prev := r.lastCPU
	r.lastCPU = current
	totalDelta := current.total - prev.total
	idleDelta := current.idle - prev.idle
	if totalDelta == 0 || idleDelta > totalDelta {
		return 0, nil
	}
	return (float64(totalDelta-idleDelta) / float64(totalDelta)) * 100, nil
}

func (r *Reader) memoryStats() (pct, totalGB, usedGB float64, err error) {
	total, available, e := readMemInfo(filepath.Join(r.root, "proc", "meminfo"))
	if e != nil {
		err = e
		return
	}
	if total == 0 || available > total {
		return
	}
	used := total - available
	pct = (float64(used) / float64(total)) * 100
	totalGB = float64(total) / bytesPerGiB
	usedGB = float64(used) / bytesPerGiB
	return
}

// diskUsage counts the way df does: blocks reserved for root are not used space, and the
// percentage is of the space an ordinary user can fill (used + available).
func diskUsage(blocks, free, available, blockSize uint64) (pct, totalGB, usedGB float64) {
	if blocks == 0 || free > blocks {
		return
	}
	used := blocks - free
	if used+available > 0 {
		pct = float64(used) / float64(used+available) * 100
	}
	return pct, float64(blocks*blockSize) / bytesPerGiB, float64(used*blockSize) / bytesPerGiB
}

func readCPUSample(path string) (cpuSample, error) {
	file, err := os.Open(path)
	if err != nil {
		return cpuSample{}, fmt.Errorf("read cpu stat: %w", err)
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	if !scanner.Scan() {
		return cpuSample{}, fmt.Errorf("cpu stat is empty")
	}
	fields := strings.Fields(scanner.Text())
	if len(fields) < 5 || fields[0] != "cpu" {
		return cpuSample{}, fmt.Errorf("invalid cpu stat")
	}
	var values []uint64
	for _, field := range fields[1:] {
		value, err := strconv.ParseUint(field, 10, 64)
		if err != nil {
			return cpuSample{}, fmt.Errorf("parse cpu stat: %w", err)
		}
		values = append(values, value)
	}
	total := uint64(0)
	for i, value := range values {
		// guest and guest_nice (fields 9 and 10) are already in user and nice.
		if i < 8 {
			total += value
		}
	}
	idle := values[3]
	if len(values) > 4 {
		idle += values[4]
	}
	return cpuSample{idle: idle, total: total}, nil
}

// readNetSamples reads the byte counters of the interfaces that count toward the server's traffic.
// It reads the host's /sys and not /proc/net/dev: that file shows the network of whoever reads it,
// which is this container's, and another process's copy is hidden where /proc is mounted with hidepid.
func readNetSamples(dir string) map[string]netSample {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	exists := func(name, link string) bool {
		paths, _ := filepath.Glob(filepath.Join(dir, name, link))
		return len(paths) > 0
	}
	hardware := false
	for _, entry := range entries {
		hardware = hardware || exists(entry.Name(), "device")
	}
	samples := map[string]netSample{}
	for _, entry := range entries {
		name := entry.Name()
		// The rule of InterfaceLinks.Counts in web/backend/internal/collector/interfaces.go; change both.
		// A bond, bridge, VLAN or tunnel shows the traffic of the hardware below it a second time.
		counts := exists(name, "device") && !exists(name, "master/device")
		if !hardware {
			counts = name != "lo"
			for _, link := range []string{"master", "bridge", "tun_flags", "lower_*"} {
				counts = counts && !exists(name, link)
			}
		}
		if !counts {
			continue
		}
		rx, errRx := readCounter(filepath.Join(dir, name, "statistics", "rx_bytes"))
		tx, errTx := readCounter(filepath.Join(dir, name, "statistics", "tx_bytes"))
		if errRx == nil && errTx == nil {
			samples[name] = netSample{rxBytes: rx, txBytes: tx}
		}
	}
	return samples
}

func readCounter(path string) (uint64, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return 0, err
	}
	return strconv.ParseUint(strings.TrimSpace(string(data)), 10, 64)
}

func readMemInfo(path string) (uint64, uint64, error) {
	file, err := os.Open(path)
	if err != nil {
		return 0, 0, fmt.Errorf("read meminfo: %w", err)
	}
	defer file.Close()

	var total uint64
	var available uint64
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 2 {
			continue
		}
		value, err := strconv.ParseUint(fields[1], 10, 64)
		if err != nil {
			continue
		}
		switch strings.TrimSuffix(fields[0], ":") {
		case "MemTotal":
			total = value * 1024
		case "MemAvailable":
			available = value * 1024
		}
	}
	if err := scanner.Err(); err != nil {
		return 0, 0, err
	}
	if total == 0 {
		return 0, 0, fmt.Errorf("MemTotal missing")
	}
	if available == 0 {
		return 0, 0, fmt.Errorf("MemAvailable missing")
	}
	return total, available, nil
}
