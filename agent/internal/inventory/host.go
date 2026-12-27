package inventory

import (
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"strings"
)

// Host reads the list of the server itself through the read-only mount of its root.
type Host struct {
	root     string
	rpmStamp string
	rpmItems []Item
}

func NewHost(root string) *Host { return &Host{root: root} }

func (h *Host) read(path string) string {
	content, _ := os.ReadFile(filepath.Join(h.root, path))
	return string(content)
}

// Items returns the operating system, the kernel and every installed package.
func (h *Host) Items() []Item {
	var items []Item
	osRelease := h.read("etc/os-release")
	if osRelease == "" {
		osRelease = h.read("usr/lib/os-release")
	}
	if item, ok := parseOSRelease(osRelease, h.read("etc/debian_version")); ok {
		items = append(items, item)
	}
	// Containers share the server's kernel, so this is right without the mount as well.
	if kernel, err := os.ReadFile("/proc/sys/kernel/osrelease"); err == nil {
		items = append(items, Item{Kind: KindKernel, Name: "Linux kernel", Version: strings.TrimSpace(string(kernel))})
	}
	packages := h.packages()
	if len(packages) == 0 {
		return append(items, unread())
	}
	return append(items, packages...)
}

func (h *Host) packages() []Item {
	var items []Item
	if file, err := os.Open(filepath.Join(h.root, "var/lib/dpkg/status")); err == nil {
		found, err := parseDpkg(file)
		file.Close()
		if err != nil {
			log.Printf("reading the server's dpkg list failed: %v", err)
		}
		items = append(items, found...)
	}
	if file, err := os.Open(filepath.Join(h.root, "lib/apk/db/installed")); err == nil {
		found, err := parseApk(file)
		file.Close()
		if err != nil {
			log.Printf("reading the server's apk list failed: %v", err)
		}
		items = append(items, found...)
	}
	return append(items, h.rpm()...)
}

// rpm copies and parses the database only when it changed. While rpm is writing the copy may not open;
// the last list stays then, and the next round reads it.
func (h *Host) rpm() []Item {
	for _, dir := range rpmDirs {
		dir = filepath.Join(h.root, dir)
		stamp := rpmStamp(dir)
		if stamp == "" {
			continue
		}
		if stamp == h.rpmStamp {
			return h.rpmItems
		}
		items, err := copyAndParseRPM(dir)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			log.Printf("reading the server's rpm list failed: %v", err)
			return h.rpmItems
		}
		h.rpmStamp, h.rpmItems = stamp, items
		return items
	}
	return nil
}

// rpmStamp changes with every write to the database, and is "" when the directory has none.
func rpmStamp(dir string) string {
	stamp := ""
	for _, name := range append([]string{rpmWAL}, rpmFiles...) {
		if info, err := os.Stat(filepath.Join(dir, name)); err == nil {
			stamp += fmt.Sprintf("%s %d %d ", name, info.Size(), info.ModTime().UnixNano())
		}
	}
	return stamp
}

func copyAndParseRPM(dir string) ([]Item, error) {
	before := rpmStamp(dir)
	temp, err := os.MkdirTemp("", "rpm")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(temp)
	for _, name := range append(append([]string{}, rpmFiles...), rpmWAL) {
		file, err := os.Open(filepath.Join(dir, name))
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		err = copyTo(filepath.Join(temp, name), file)
		file.Close()
		if err != nil {
			return nil, err
		}
	}
	if rpmStamp(dir) != before {
		return nil, errors.New("rpm changed it while it was copied")
	}
	return parseRPM(temp)
}
