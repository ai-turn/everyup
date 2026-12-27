package inventory

import (
	"bytes"
	"context"
	"errors"
	"io"
	"io/fs"
	"log"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"

	"github.com/aiturn/everyup/agent/internal/discovery"
)

// Docker is what the reader needs of discovery.DockerClient.
type Docker interface {
	ImageEnv(ctx context.Context, imageID string) ([]string, error)
	Archive(ctx context.Context, containerID, path string) (io.ReadCloser, error)
}

// Images reads the packages inside container images, once per image.
type Images struct {
	docker Docker
	read   map[string][]Item // by image ID
}

func NewImages(docker Docker) *Images { return &Images{docker: docker, read: map[string][]Item{}} }

// Add writes what the containers hold to the report. Containers of the same image share their lines.
func (m *Images) Add(ctx context.Context, report *Report, containers []discovery.Target) {
	type group struct {
		keys      []string
		container discovery.Target
	}
	var groups []*group
	byImage := map[string]*group{}
	for _, container := range containers {
		// The reference is part of it: two tags can be the same image.
		id := container.ImageID + " " + container.Image
		if byImage[id] == nil {
			byImage[id] = &group{container: container}
			groups = append(groups, byImage[id])
		}
		if key := container.Key; !slices.Contains(byImage[id].keys, key) {
			byImage[id].keys = append(byImage[id].keys, key)
		}
	}
	used := map[string]bool{}
	for _, g := range groups {
		if ctx.Err() != nil {
			return
		}
		imageID := g.container.ImageID
		used[imageID] = true
		items, known := m.read[imageID]
		if !known {
			var err error
			if items, err = m.image(ctx, g.container); err != nil {
				log.Printf("reading the packages of the image %s failed: %v", g.container.Image, err)
			} else {
				m.read[imageID] = items
			}
		}
		if ref, ok := imageRef(g.container.Image); ok {
			items = append([]Item{ref}, items...)
		}
		report.Containers(g.keys, items)
	}
	for imageID := range m.read {
		if !used[imageID] {
			delete(m.read, imageID)
		}
	}
}

// image returns what could be read also when it returns an error; the next round tries again then.
func (m *Images) image(ctx context.Context, container discovery.Target) ([]Item, error) {
	env, failed := m.docker.ImageEnv(ctx, container.ImageID)
	items := ImagePrograms(env)
	file := func(path string) string {
		var content bytes.Buffer
		err := m.files(ctx, container.ID, path, func(_ string, r io.Reader) error {
			content.Reset()
			_, err := io.Copy(&content, r)
			return err
		})
		failed = errors.Join(failed, err)
		return content.String()
	}
	// One of the two is a link to the other, and Docker returns a link as a link.
	osRelease := file("/usr/lib/os-release")
	if osRelease == "" {
		osRelease = file("/etc/os-release")
	}
	debianVersion := ""
	if strings.Contains(osRelease, "ID=debian") {
		debianVersion = file("/etc/debian_version")
	}
	if item, ok := parseOSRelease(osRelease, debianVersion); ok {
		items = append(items, item)
	}

	packages, err := m.packages(ctx, container.ID)
	failed = errors.Join(failed, err)
	if len(packages) == 0 {
		packages = []Item{unread()}
	}
	return append(items, packages...), failed
}

func (m *Images) packages(ctx context.Context, containerID string) ([]Item, error) {
	var items []Item
	for _, list := range []struct {
		path  string
		parse func(io.Reader) ([]Item, error)
	}{
		{"/var/lib/dpkg/status", parseDpkg},
		{"/var/lib/dpkg/status.d", parseDpkg},
		{"/lib/apk/db/installed", parseApk},
		{"/usr/lib/apk/db/installed", parseApk},
	} {
		// Taken into memory first: Docker holds the container's lock until the stream ends.
		var content bytes.Buffer
		err := m.files(ctx, containerID, list.path, func(name string, r io.Reader) error {
			if strings.HasSuffix(name, ".md5sums") {
				return nil
			}
			_, err := io.Copy(&content, r)
			content.WriteString("\n\n") // status.d has one file per package
			return err
		})
		if err != nil {
			return items, err
		}
		found, err := list.parse(&content)
		if err != nil {
			return items, err
		}
		items = append(items, found...)
		if len(items) > 0 {
			return items, nil
		}
	}

	for _, dir := range rpmDirs {
		temp, err := os.MkdirTemp("", "rpm")
		if err != nil {
			return nil, err
		}
		defer os.RemoveAll(temp)
		err = m.files(ctx, containerID, "/"+dir, func(name string, r io.Reader) error {
			if name = path.Base(name); name != rpmWAL && !slices.Contains(rpmFiles, name) {
				return nil
			}
			return copyTo(filepath.Join(temp, name), r)
		})
		if err != nil {
			return nil, err
		}
		found, err := parseRPM(temp)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		return found, err
	}
	return nil, nil
}

// files visits the regular files at a path of the container; there are none when the path does not exist.
func (m *Images) files(ctx context.Context, containerID, path string, visit func(string, io.Reader) error) error {
	archive, err := m.docker.Archive(ctx, containerID, path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer archive.Close()
	return readTar(archive, visit)
}
