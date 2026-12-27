package inventory

import (
	"archive/tar"
	"bytes"
	"context"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/aiturn/everyup/agent/internal/discovery"
)

const dpkgStatus = `Package: openssl
Status: install ok installed
Architecture: amd64
Version: 3.0.13-0ubuntu3.6
Description: Secure Sockets Layer toolkit
 Version: not a field

Package: libssl3t64
Status: hold ok installed
Source: openssl (3.0.13-0ubuntu3)
Version: 3.0.13-0ubuntu3.6

Package: apache2
Status: deinstall ok config-files
Version: 2.4.58-1ubuntu8
`

func TestHost(t *testing.T) {
	root := t.TempDir()
	write := func(path, content string) {
		t.Helper()
		path = filepath.Join(root, path)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	text := func() string {
		var report Report
		report.Host(NewHost(root).Items())
		return string(report.Bytes())
	}
	if got := text(); !strings.HasSuffix(got, "unread\tpackages\t\n") {
		t.Errorf("a server whose files are not mounted: %q", got)
	}
	write("etc/os-release", "PRETTY_NAME=\"Ubuntu 24.04.3 LTS\"\nNAME=\"Ubuntu\"\nVERSION_ID=\"24.04\"\nVERSION=\"24.04.3 LTS (Noble Numbat)\"\n")
	write("var/lib/dpkg/status", dpkgStatus)
	want := "package\topenssl\t3.0.13-0ubuntu3.6\npackage\tlibssl3t64\t3.0.13-0ubuntu3.6\topenssl\n"
	if got := text(); !strings.HasPrefix(got, "os\tUbuntu\t24.04.3\n") || !strings.HasSuffix(got, want) {
		t.Errorf("got %q", got)
	}
}

func TestOSRelease(t *testing.T) {
	for _, test := range [][3]string{
		{"NAME=\"Debian GNU/Linux\"\nID=debian\nVERSION_ID=\"12\"\nVERSION=\"12 (bookworm)\"", "12.8\n", "12.8"},
		{"NAME=\"AlmaLinux\"\nVERSION=\"9.5 (Teal Serval)\"\nVERSION_ID=\"9.5\"", "", "9.5"},
		{"NAME=\"Alpine Linux\"\nVERSION_ID=3.22.1", "", "3.22.1"},
	} {
		if item, ok := parseOSRelease(test[0], test[1]); !ok || item.Version != test[2] {
			t.Errorf("%q: %+v", test[0], item)
		}
	}
}

func TestImagePrograms(t *testing.T) {
	items := ImagePrograms([]string{"PATH=/bin", "NGINX_VERSION=1.27.0", "DB_PASSWORD=hunter2", "SECRET_VERSION=hunter2", "JAVA_VERSION=jdk-21.0.5+11", "MY_APP_VERSION=2.0"})
	if len(items) != 3 || items[0].Name != "nginx" || items[1].Version != "jdk-21.0.5+11" || items[2].Name != "my-app" {
		t.Errorf("%+v", items)
	}
}

func TestImageRef(t *testing.T) {
	for ref, want := range map[string]string{
		"nginx": "nginx latest", "registry:5000/shop/api:1.4": "registry:5000/shop/api 1.4", "registry:5000/api": "registry:5000/api latest",
		"redis:8@sha256:0123456789abcdef0123": "redis 8", "redis@sha256:0123456789abcdef0123": "redis sha256:0123456789ab",
	} {
		if item, _ := imageRef(ref); item.Name+" "+item.Version != want {
			t.Errorf("imageRef(%q) = %+v", ref, item)
		}
	}
	if _, ok := imageRef("sha256:0123"); ok {
		t.Error("an image ID is not a reference")
	}
}

// fakeDocker holds the files of its containers by "<container>:<path>".
type fakeDocker struct {
	files    map[string]string
	requests int
	fail     bool
}

func (d *fakeDocker) ImageEnv(_ context.Context, imageID string) ([]string, error) {
	return []string{"NGINX_VERSION=1.27.0"}, nil
}

func (d *fakeDocker) Archive(_ context.Context, containerID, path string) (io.ReadCloser, error) {
	d.requests++
	if d.fail {
		return nil, errors.New("docker is restarting")
	}
	content, ok := d.files[containerID+":"+path]
	if !ok {
		return nil, fs.ErrNotExist
	}
	var out bytes.Buffer
	archive := tar.NewWriter(&out)
	_ = archive.WriteHeader(&tar.Header{Name: filepath.Base(path), Typeflag: tar.TypeReg, Mode: 0o644, Size: int64(len(content))})
	_, _ = archive.Write([]byte(content))
	_ = archive.Close()
	return io.NopCloser(&out), nil
}

func TestImages(t *testing.T) {
	docker := &fakeDocker{files: map[string]string{"c1:/lib/apk/db/installed": "P:libssl3\nV:3.3.5-r0\no:openssl\n\n"}, fail: true}
	containers := []discovery.Target{
		{ID: "c1", Key: "shop:web", Image: "nginx:1.27", ImageID: "sha256:a"},
		{ID: "c2", Key: "shop:web2", Image: "nginx:1.27", ImageID: "sha256:a"},
		{ID: "c3", Key: "probe", Image: "probe", ImageID: "sha256:b"},
	}
	images := NewImages(docker)
	round := func() string {
		var report Report
		images.Add(context.Background(), &report, containers)
		return string(report.Bytes())
	}
	if got := round(); !strings.Contains(got, "in\tshop:web\tshop:web2\nimage\tnginx\t1.27\nprogram\tnginx\t1.27.0\nunread\tpackages\t\n") {
		t.Errorf("Docker did not answer: %q", got)
	}
	docker.fail = false
	want := "in\tshop:web\tshop:web2\nimage\tnginx\t1.27\nprogram\tnginx\t1.27.0\npackage\tlibssl3\t3.3.5-r0\topenssl\n" +
		"in\tprobe\nimage\tprobe\tlatest\nprogram\tnginx\t1.27.0\nunread\tpackages\t\n"
	if got := round(); got != want {
		t.Errorf("got %q\nwant %q", got, want)
	}
	docker.requests = 0
	if got := round(); got != want || docker.requests != 0 {
		t.Errorf("the images were read again: %d requests", docker.requests)
	}
}
