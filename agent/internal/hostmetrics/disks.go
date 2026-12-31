package hostmetrics

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Disk is one filesystem of the host, in bytes. Size is what can be filled: the total without the
// blocks reserved for root, which are neither used space nor usable. df's Use% is Used of Size.
type Disk struct {
	Mount string
	Total float64
	Used  float64
	Size  float64
}

func (d Disk) Percent() float64 {
	if d.Size <= 0 {
		return 0
	}
	return d.Used / d.Size * 100
}

func newDisk(blocks, free, available, blockSize uint64) Disk {
	if blocks == 0 || free > blocks {
		return Disk{}
	}
	used := blocks - free
	return Disk{Total: float64(blocks * blockSize), Used: float64(used * blockSize), Size: float64((used + available) * blockSize)}
}

// disks measures every disk of the host and picks the fullest one. With EVERYUP_HOST_DISK_PATH set, and
// where the host has no disk to list (its / is an overlay, as in Docker Desktop), it measures that one
// path, which has no name.
func (r *Reader) disks() (fullest Disk, all []Disk, err error) {
	if r.diskPath != "" {
		fullest, err = r.measure(r.diskPath)
		return fullest, nil, err
	}
	// This process's own mounts: the ones below root are the host's, and only they can be measured here.
	// A disk that is missing from /hostfs would read as the disk below its mount point.
	mounts, err := os.ReadFile("/proc/self/mounts")
	if err != nil {
		return Disk{}, nil, fmt.Errorf("read mounts: %w", err)
	}
	filesystems, err := os.ReadFile(filepath.Join(r.root, "proc", "filesystems"))
	if err != nil {
		return Disk{}, nil, fmt.Errorf("read filesystems: %w", err)
	}
	seen := map[string]bool{}
	for _, m := range diskMounts(string(mounts), string(filesystems), r.root) {
		if seen[m.device] {
			continue
		}
		disk, err := r.measure(m.path)
		if err != nil || disk.Size <= 0 {
			continue
		}
		seen[m.device] = true
		disk.Mount = m.name
		all = append(all, disk)
		if len(all) == 1 || disk.Percent() > fullest.Percent() {
			fullest = disk
		}
	}
	if len(all) == 0 {
		fullest, err = r.measure(r.root + "/")
	}
	return fullest, all, err
}

type diskMount struct{ device, path, name string }

// diskMounts lists the mounts below root that are disks, the shortest path first: a device mounted in
// several places goes by that one. The rule is the one of servers without Docker, where the OpenTelemetry
// Collector lists the filesystems that need a device (and zfs) and collector_install.sh excludes the
// read-only images, which are always 100% full; change both. Network disks need no device, so a file
// server that does not answer is never asked.
func diskMounts(mounts, filesystems, root string) []diskMount {
	onDisk := map[string]bool{"zfs": true}
	for _, line := range strings.Split(filesystems, "\n") {
		if fields := strings.Fields(line); len(fields) == 1 {
			onDisk[fields[0]] = true
		}
	}
	for _, image := range []string{"squashfs", "iso9660", "erofs", "udf"} {
		delete(onDisk, image)
	}
	var found []diskMount
	for _, line := range strings.Split(mounts, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 3 || !onDisk[fields[2]] {
			continue
		}
		path := unescapeMount(fields[1])
		name, below := strings.CutPrefix(path, root)
		if !below || (name != "" && name[0] != '/') {
			continue
		}
		// The layers of containers, where Docker keeps them on zfs or devicemapper and not on overlay.
		if strings.Contains(name, "/zfs/graph/") || strings.Contains(name, "/devicemapper/mnt/") {
			continue
		}
		if name == "" {
			name = "/"
		}
		found = append(found, diskMount{device: fields[0], path: path, name: name})
	}
	sort.Slice(found, func(i, j int) bool {
		if a, b := found[i].name, found[j].name; len(a) != len(b) {
			return len(a) < len(b)
		} else {
			return a < b
		}
	})
	return found
}

// unescapeMount undoes the octal escapes the kernel writes for space, tab, newline and backslash.
func unescapeMount(path string) string {
	var out strings.Builder
	for i := 0; i < len(path); i++ {
		if path[i] == '\\' && i+3 < len(path) {
			if char, err := strconv.ParseUint(path[i+1:i+4], 8, 8); err == nil {
				out.WriteByte(byte(char))
				i += 3
				continue
			}
		}
		out.WriteByte(path[i])
	}
	return out.String()
}

const diskWait = 2 * time.Second

// measure asks for one disk without letting it hold up the rest: a disk that does not answer is left
// out, and not asked again until the earlier question returns.
func (r *Reader) measure(path string) (Disk, error) {
	r.mu.Lock()
	waiting := r.waiting[path]
	r.waiting[path] = true
	r.mu.Unlock()
	if waiting {
		return Disk{}, fmt.Errorf("disk %s does not answer", path)
	}
	type answer struct {
		disk Disk
		err  error
	}
	answers := make(chan answer, 1)
	go func() {
		disk, err := r.stat(path)
		r.mu.Lock()
		delete(r.waiting, path)
		r.mu.Unlock()
		answers <- answer{disk, err}
	}()
	timeout := time.NewTimer(diskWait)
	defer timeout.Stop()
	select {
	case a := <-answers:
		return a.disk, a.err
	case <-timeout.C:
		return Disk{}, fmt.Errorf("disk %s does not answer", path)
	}
}
