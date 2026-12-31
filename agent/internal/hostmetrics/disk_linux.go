//go:build linux

package hostmetrics

import "syscall"

func statDisk(path string) (Disk, error) {
	var stat syscall.Statfs_t
	if err := syscall.Statfs(path, &stat); err != nil {
		return Disk{}, err
	}
	return newDisk(stat.Blocks, stat.Bfree, stat.Bavail, uint64(stat.Bsize)), nil
}
