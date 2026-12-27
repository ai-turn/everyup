package inventory

import (
	"fmt"
	"io"
	"os"
	"path/filepath"

	rpmdb "github.com/knqyf263/go-rpmdb/pkg"
	_ "modernc.org/sqlite" // go-rpmdb opens the RHEL 9 database with the "sqlite" driver
)

// The package database is one of these: SQLite (RHEL 9), NDB (SUSE) or Berkeley DB (RHEL 8). rpm can leave
// its newest changes in the -wal file.
var rpmFiles = []string{"rpmdb.sqlite", "Packages.db", "Packages"}

const rpmWAL = "rpmdb.sqlite-wal"

// Newer distributions moved the database and left a link that may not resolve from outside their root.
var rpmDirs = []string{"var/lib/rpm", "usr/lib/sysimage/rpm"}

// maxRPMDatabase is far above a real one (a server with 2,000 packages has about 150 MB).
const maxRPMDatabase = 1 << 30

// parseRPM reads the database in a directory only the Collector writes to. SQLite wants to write beside the
// database it opens, and rpm may be changing the original, so callers copy it there first.
func parseRPM(dir string) ([]Item, error) {
	for _, name := range rpmFiles {
		path := filepath.Join(dir, name)
		if info, err := os.Stat(path); err != nil || info.Size() == 0 {
			continue
		}
		db, err := rpmdb.Open(path)
		if err != nil {
			return nil, fmt.Errorf("open rpm database: %w", err)
		}
		defer db.Close()
		packages, err := db.ListPackages()
		if err != nil {
			return nil, fmt.Errorf("read rpm database: %w", err)
		}
		items := make([]Item, 0, len(packages))
		for _, p := range packages {
			// Web takes the version and ".src.rpm" off the source package's file name.
			items = append(items, Item{Kind: KindPackage, Name: p.Name, Version: p.Version + "-" + p.Release, Source: p.SourceRpm})
		}
		return items, nil
	}
	return nil, os.ErrNotExist
}

func copyTo(path string, content io.Reader) error {
	file, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	n, err := io.Copy(file, io.LimitReader(content, maxRPMDatabase))
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err == nil && n == maxRPMDatabase {
		err = fmt.Errorf("%s is too large", filepath.Base(path))
	}
	return err
}
