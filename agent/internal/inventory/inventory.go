// Package inventory reads which programs, in which versions, the server and its container images hold.
// It only reads files: nothing it finds is ever run.
package inventory

import (
	"archive/tar"
	"bufio"
	"bytes"
	"errors"
	"io"
	"regexp"
	"strings"
)

// Item is one line of the list EveryUp Web receives (see handlers/inventory.go in web/backend).
type Item struct {
	Kind    string
	Name    string
	Version string
	Source  string // the package's source package: security notices name that one (libssl3 comes from openssl)
}

const (
	KindOS      = "os"
	KindKernel  = "kernel"
	KindProgram = "program" // a container image's own *_VERSION setting
	KindImage   = "image"
	KindPackage = "package"
	// KindUnread says that the package list could not be read, so that a search that finds nothing is
	// not taken for "not installed".
	KindUnread = "unread"
)

func unread() Item { return Item{Kind: KindUnread, Name: "packages"} }

// Report is the whole list of one server in the form Web takes: tab-separated lines, and "in" lines
// that say which containers the lines after them belong to.
type Report struct{ buf bytes.Buffer }

// Host adds what is installed on the server itself. Call it first.
func (r *Report) Host(items []Item) { r.write(items) }

// Containers adds what the containers with these keys hold; they run the same image.
func (r *Report) Containers(keys []string, items []Item) {
	fields := []string{"in"}
	for _, key := range keys {
		fields = append(fields, clean(key))
	}
	r.buf.WriteString(strings.Join(fields, "\t") + "\n")
	r.write(items)
}

func (r *Report) write(items []Item) {
	for _, item := range items {
		line := item.Kind + "\t" + clean(item.Name) + "\t" + clean(item.Version)
		if item.Source != "" && item.Source != item.Name {
			line += "\t" + clean(item.Source)
		}
		r.buf.WriteString(line + "\n")
	}
}

func (r *Report) Bytes() []byte { return r.buf.Bytes() }

func clean(value string) string {
	return strings.TrimSpace(strings.NewReplacer("\t", " ", "\n", " ", "\r", " ").Replace(value))
}

// parseDpkg reads /var/lib/dpkg/status, or one file of the status.d directory distroless images have.
func parseDpkg(r io.Reader) ([]Item, error) {
	var items []Item
	item, status := Item{Kind: KindPackage}, ""
	flush := func() {
		// "deinstall ok config-files" is a removed package. status.d files have no Status line.
		if item.Name != "" && item.Version != "" && (status == "" || strings.HasSuffix(status, " installed")) {
			items = append(items, item)
		}
		item, status = Item{Kind: KindPackage}, ""
	}
	err := eachLine(r, func(line string) {
		if line == "" {
			flush()
			return
		}
		name, value, ok := strings.Cut(line, ": ")
		if !ok {
			return
		}
		switch name {
		case "Package":
			item.Name = value
		case "Version":
			item.Version = value
		case "Status":
			status = value
		case "Source": // "openssl" or "openssl (3.0.13-0ubuntu3)"
			item.Source, _, _ = strings.Cut(value, " ")
		}
	})
	flush()
	return items, err
}

// parseApk reads Alpine's /lib/apk/db/installed.
func parseApk(r io.Reader) ([]Item, error) {
	var items []Item
	item := Item{Kind: KindPackage}
	flush := func() {
		if item.Name != "" && item.Version != "" {
			items = append(items, item)
		}
		item = Item{Kind: KindPackage}
	}
	err := eachLine(r, func(line string) {
		switch {
		case line == "":
			flush()
		case strings.HasPrefix(line, "P:"):
			item.Name = line[2:]
		case strings.HasPrefix(line, "V:"):
			item.Version = line[2:]
		case strings.HasPrefix(line, "o:"):
			item.Source = line[2:]
		}
	})
	flush()
	return items, err
}

// eachLine calls visit for every line and only skips lines that are too long to be one of the fields.
func eachLine(r io.Reader, visit func(string)) error {
	reader := bufio.NewReaderSize(r, 64<<10)
	for {
		line, err := reader.ReadSlice('\n')
		if errors.Is(err, bufio.ErrBufferFull) {
			for errors.Is(err, bufio.ErrBufferFull) {
				_, err = reader.ReadSlice('\n')
			}
			line = nil
			if err == nil {
				continue
			}
		}
		if len(line) > 0 {
			visit(strings.TrimRight(string(line), "\r\n"))
		}
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
	}
}

// parseOSRelease reads /etc/os-release. debianVersion is /etc/debian_version, which alone has Debian's
// point release.
func parseOSRelease(content, debianVersion string) (Item, bool) {
	values := map[string]string{}
	for _, line := range strings.Split(content, "\n") {
		if key, value, ok := strings.Cut(strings.TrimSpace(line), "="); ok {
			values[key] = strings.Trim(value, `"'`)
		}
	}
	// VERSION has the point release that VERSION_ID leaves out ("24.04.3 LTS (Noble Numbat)").
	version, _, _ := strings.Cut(values["VERSION"], " ")
	if !startsWithDigit(version) {
		version = values["VERSION_ID"]
	}
	if debianVersion = strings.TrimSpace(debianVersion); values["ID"] == "debian" && startsWithDigit(debianVersion) {
		version = debianVersion
	}
	name := values["NAME"]
	return Item{Kind: KindOS, Name: name, Version: version}, name != "" && version != ""
}

func startsWithDigit(value string) bool { return value != "" && value[0] >= '0' && value[0] <= '9' }

var versionValue = regexp.MustCompile(`^(v|V|go|jdk-?)?[0-9][0-9A-Za-z.+:~_-]{0,99}$`)

// ImagePrograms reads the *_VERSION settings of an image, which official images name their program with.
// Other settings are never looked at, and a value that is not a version is left out: it could be a secret.
func ImagePrograms(env []string) []Item {
	var items []Item
	for _, entry := range env {
		name, value, _ := strings.Cut(entry, "=")
		product, ok := strings.CutSuffix(name, "_VERSION")
		if !ok || product == "" || !versionValue.MatchString(value) {
			continue
		}
		items = append(items, Item{Kind: KindProgram, Name: strings.ToLower(strings.ReplaceAll(product, "_", "-")), Version: value})
	}
	return items
}

// imageRef splits "grafana/grafana:11.2.0". A digest stands for the version when there is no tag.
func imageRef(ref string) (Item, bool) {
	if ref == "" || strings.HasPrefix(ref, "sha256:") {
		return Item{}, false // the tag moved to a newer image, and only the ID is left
	}
	name, digest, _ := strings.Cut(ref, "@")
	version := ""
	if colon := strings.LastIndex(name, ":"); colon > strings.LastIndex(name, "/") {
		name, version = name[:colon], name[colon+1:]
	}
	if version == "" && digest != "" {
		version = digest[:min(len(digest), len("sha256:")+12)]
	}
	if version == "" {
		version = "latest"
	}
	return Item{Kind: KindImage, Name: name, Version: version}, true
}

// readTar visits the regular files of a tar stream.
func readTar(r io.Reader, visit func(name string, content io.Reader) error) error {
	for archive := tar.NewReader(r); ; {
		header, err := archive.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		if header.Typeflag != tar.TypeReg {
			continue
		}
		if err := visit(header.Name, archive); err != nil {
			return err
		}
	}
}
