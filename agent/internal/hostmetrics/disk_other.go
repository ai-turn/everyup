//go:build !linux

package hostmetrics

func statDisk(path string) (Disk, error) {
	return Disk{}, nil
}
