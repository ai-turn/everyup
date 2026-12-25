package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"github.com/aiturn/everyup/internal/crypto"
)

// runBackup is `server backup <file>`. It is safe next to a running server: VACUUM INTO reads one
// consistent snapshot, while copying the .db file (with or without -wal) can give a corrupt copy.
func runBackup(dbPath string, args []string, out io.Writer) error {
	if len(args) != 1 || args[0] == "" {
		return errors.New("usage: server backup <file>")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	dst, err := filepath.Abs(args[0])
	if err != nil {
		return err
	}
	size, err := backupDatabase(ctx, dbPath, dst)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Backup created: %s\nSize: %d bytes\nIntegrity check: ok\n\n", dst, size)
	fmt.Fprintln(out, "The encryption key is NOT in this file. Without it, restored notification channel secrets and API keys cannot be read.")
	if os.Getenv("EVERYUP_ENCRYPTION_KEY") != "" {
		fmt.Fprintln(out, "Keep the value of EVERYUP_ENCRYPTION_KEY in a separate, safe place.")
	} else {
		keyPath, err := filepath.Abs(crypto.KeyFilePath())
		if err != nil {
			return err
		}
		fmt.Fprintf(out, "Keep the contents of %s in a separate, safe place.\n", keyPath)
	}
	return nil
}

func backupDatabase(ctx context.Context, src, dst string) (size int64, err error) {
	// Reserving the name first means an existing file is never touched, and everything removed below is ours.
	f, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return 0, err
	}
	f.Close()
	defer func() {
		if err != nil {
			os.Remove(dst)
			os.Remove(dst + "-journal")
		}
	}()

	// mode=rw: a wrong path is an error instead of an empty new database.
	if err := withSQLite(src, "mode=rw&_pragma=busy_timeout(10000)", func(db *sql.DB) error {
		_, err := db.ExecContext(ctx, `VACUUM INTO ?`, dst)
		return err
	}); err != nil {
		return 0, fmt.Errorf("copy %s: %w", src, err)
	}

	if err := withSQLite(dst, "mode=rw&_pragma=journal_mode(DELETE)&_pragma=secure_delete(1)", func(db *sql.DB) error {
		// Old installations still have the key here, next to the secrets it decrypts.
		if _, err := db.ExecContext(ctx, `DELETE FROM app_settings WHERE key = 'encryption_key'`); err != nil {
			return err
		}
		var result string
		if err := db.QueryRowContext(ctx, `PRAGMA integrity_check`).Scan(&result); err != nil {
			return err
		}
		if result != "ok" {
			return fmt.Errorf("integrity check failed: %s", result)
		}
		return nil
	}); err != nil {
		return 0, fmt.Errorf("check the copy: %w", err)
	}

	// VACUUM INTO does not flush to disk.
	f, err = os.OpenFile(dst, os.O_RDWR, 0)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	if err := f.Sync(); err != nil {
		return 0, err
	}
	info, err := f.Stat()
	if err != nil {
		return 0, err
	}
	return info.Size(), nil
}

func withSQLite(path, query string, fn func(*sql.DB) error) error {
	db, err := sql.Open("sqlite", fmt.Sprintf("file:%s?%s", path, query))
	if err != nil {
		return err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	return fn(db)
}
