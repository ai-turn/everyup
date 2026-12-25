package main

import (
	"bytes"
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/aiturn/everyup/internal/database"
)

func TestBackupWhileWriting(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "monitoring.db")
	if err := database.Connect(src); err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	key := strings.Repeat("ab", 32)
	exec := func(q string, args ...any) {
		if _, err := database.DB.Exec(q, args...); err != nil {
			t.Error(err)
		}
	}
	exec(`INSERT INTO app_settings (key, value) VALUES ('encryption_key', ?), ('kept', 'yes')`, key)
	exec(`CREATE TABLE load (id INTEGER PRIMARY KEY, a INTEGER, b INTEGER)`)

	done := make(chan struct{})
	var writer sync.WaitGroup
	writer.Add(1)
	go func() {
		defer writer.Done()
		for i := 0; ; i++ {
			select {
			case <-done:
				return
			default:
				exec(`INSERT INTO load (a, b) VALUES (?, ?)`, i, i)
			}
		}
	}()
	dst := filepath.Join(dir, "backup.db")
	var out bytes.Buffer
	err := runBackup(src, []string{dst}, &out)
	close(done)
	writer.Wait()
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{dst, "Integrity check: ok", "NOT in this file", ".encryption_key"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("output lacks %q: %s", want, out.String())
		}
	}

	data, _ := os.ReadFile(dst)
	if bytes.Contains(data, []byte(key)) {
		t.Error("the backup contains the encryption key")
	}
	if left, _ := filepath.Glob(dst + "-*"); len(left) > 0 {
		t.Errorf("backup is not a single file: %v", left)
	}
	if err := withSQLite(dst, "mode=ro", func(db *sql.DB) error {
		var kept string
		return db.QueryRow(`SELECT value FROM app_settings WHERE key = 'kept'`).Scan(&kept)
	}); err != nil {
		t.Errorf("read the backup: %v", err)
	}

	// An existing file, even an empty one (which SQLite itself would fill), stays as it is.
	empty := filepath.Join(dir, "empty.db")
	os.WriteFile(empty, nil, 0600)
	for _, path := range []string{dst, empty} {
		before, _ := os.ReadFile(path)
		if err := runBackup(src, []string{path}, &out); err == nil {
			t.Errorf("overwrote %s", path)
		}
		if after, _ := os.ReadFile(path); !bytes.Equal(before, after) {
			t.Errorf("changed %s", path)
		}
	}
}

func TestFailedBackupLeavesNoFile(t *testing.T) {
	dir := t.TempDir()
	dst := filepath.Join(dir, "backup.db")
	src := filepath.Join(dir, "monitoring.db")
	if _, err := backupDatabase(context.Background(), src, dst); err == nil {
		t.Error("backed up a database that does not exist")
	}
	if err := database.Connect(src); err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	stopped, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := backupDatabase(stopped, src, dst); err == nil {
		t.Error("an interrupted backup succeeded")
	}
	if left, _ := filepath.Glob(filepath.Join(dir, "backup*")); len(left) > 0 {
		t.Errorf("left %v", left)
	}
}
