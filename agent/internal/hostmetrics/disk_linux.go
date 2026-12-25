//go:build linux

package hostmetrics

import "syscall"

func diskStats(path string) (pct, totalGB, usedGB float64, err error) {
	var stat syscall.Statfs_t
	if err = syscall.Statfs(path, &stat); err != nil {
		return
	}
	pct, totalGB, usedGB = diskUsage(stat.Blocks, stat.Bfree, stat.Bavail, uint64(stat.Bsize))
	return
}
