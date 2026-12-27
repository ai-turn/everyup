package agent

import (
	"os"
	"path/filepath"
	"testing"
)

func TestCopyTree(t *testing.T) {
	src := t.TempDir()
	dst := t.TempDir()

	if err := os.MkdirAll(filepath.Join(src, "node", "node_modules", "pkg"), 0o755); err != nil {
		t.Fatal(err)
	}
	files := map[string]string{
		"java/opentelemetry-javaagent.jar": "jar-bytes",
		"node/register.js":                 "console.log('hi')",
		"node/node_modules/pkg/index.js":   "module.exports = 1",
	}
	for rel, content := range files {
		if err := os.MkdirAll(filepath.Dir(filepath.Join(src, rel)), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(src, rel), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	count, err := copyTree(src, dst)
	if err != nil {
		t.Fatalf("copyTree: %v", err)
	}
	if count != len(files) {
		t.Fatalf("copied %d files, want %d", count, len(files))
	}
	for rel, content := range files {
		got, err := os.ReadFile(filepath.Join(dst, rel))
		if err != nil || string(got) != content {
			t.Fatalf("dst %s = %q, %v", rel, got, err)
		}
	}

	// A new release puts new files in place, so an app that has the old ones open (here: a link) keeps them.
	const jar = "java/opentelemetry-javaagent.jar"
	open := filepath.Join(t.TempDir(), "open.jar")
	if err := os.Link(filepath.Join(dst, jar), open); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(src, jar), []byte("new-jar"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := copyTree(src, dst); err != nil {
		t.Fatalf("re-copy: %v", err)
	}
	for path, want := range map[string]string{filepath.Join(dst, jar): "new-jar", open: "jar-bytes"} {
		if got, err := os.ReadFile(path); err != nil || string(got) != want {
			t.Fatalf("%s = %q, %v, want %q", path, got, err, want)
		}
	}
}

// An upgraded bundle must not load packages that only an earlier release had.
func TestRemoveLeftovers(t *testing.T) {
	src, dst := t.TempDir(), t.TempDir()
	write := func(root, rel string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(filepath.Join(root, rel)), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(root, rel), nil, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	const kept, nested, single = "node/node_modules/pkg/index.js", "node/node_modules/pkg/node_modules/old", "node/node_modules/pkg/old.js"
	write(src, kept)
	for _, rel := range []string{kept, nested + "/index.js", single, "team/notes.txt", "notes.txt"} {
		write(dst, rel)
	}
	if err := removeLeftovers(src, dst); err != nil {
		t.Fatal(err)
	}
	for rel, want := range map[string]bool{kept: true, nested: false, single: false, "team/notes.txt": true, "notes.txt": true} {
		if _, err := os.Stat(filepath.Join(dst, rel)); (err == nil) != want {
			t.Errorf("%s kept = %v, want %v", rel, err == nil, want)
		}
	}
}
