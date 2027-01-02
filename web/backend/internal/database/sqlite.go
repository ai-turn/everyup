package database

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"sync/atomic"
	"time"

	_ "modernc.org/sqlite" // Pure Go SQLite driver (no CGO required)
)

// DB holds the database connection
var DB *sql.DB

// Reader answers the queries that go through many rows. WAL lets them run while DB writes, so a screen
// that counts a day of requests does not hold up incoming telemetry. It sees every committed write. An
// in-memory database has only one connection, and there Reader is DB: read the rows to the end before
// the next query, as with DB.
var Reader *sql.DB

// readers is how many queries run at once, on Reader and in InParallel.
const readers = 4

// Connect establishes a connection to the SQLite database
func Connect(dbPath string) error {
	// Ensure data directory exists
	dir := filepath.Dir(dbPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return fmt.Errorf("failed to create data directory: %w", err)
	}

	var err error
	// modernc.org/sqlite uses "sqlite" as driver name
	// busy_timeout: a write waits this long (ms) for another process that has the database open,
	// such as the backup command, instead of failing at once.
	connStr := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)", dbPath)
	DB, err = sql.Open("sqlite", connStr)
	if err != nil {
		return fmt.Errorf("failed to open database: %w", err)
	}

	// Set connection pool settings
	DB.SetMaxOpenConns(1) // SQLite only supports one writer
	DB.SetMaxIdleConns(1)
	DB.SetConnMaxLifetime(time.Hour)

	// Test connection
	if err := DB.Ping(); err != nil {
		return fmt.Errorf("failed to ping database: %w", err)
	}

	// Run migrations
	if err := migrate(); err != nil {
		return fmt.Errorf("failed to run migrations: %w", err)
	}

	checkedTraffic.reset()
	Reader = DB
	if dbPath != ":memory:" {
		Reader, err = sql.Open("sqlite", fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=query_only(1)", dbPath))
		if err != nil {
			return fmt.Errorf("failed to open database for reading: %w", err)
		}
		Reader.SetMaxOpenConns(readers)
		Reader.SetMaxIdleConns(readers)
	}

	return nil
}

// Close closes the database connection
func Close() error {
	if Reader != nil && Reader != DB {
		Reader.Close()
	}
	if DB != nil {
		return DB.Close()
	}
	return nil
}

// Transaction executes a function within a transaction
func Transaction(fn func(*sql.Tx) error) error {
	tx, err := DB.Begin()
	if err != nil {
		return err
	}

	if err := fn(tx); err != nil {
		tx.Rollback()
		return err
	}

	return tx.Commit()
}

// InParallel calls run for 0 to n-1, readers at a time, and returns the first error.
func InParallel(n int, run func(i int) error) error {
	var next atomic.Int64
	errs := make(chan error, readers)
	for range readers {
		go func() {
			for {
				i := int(next.Add(1)) - 1
				if i >= n {
					errs <- nil
					return
				}
				if err := run(i); err != nil {
					next.Store(int64(n))
					errs <- err
					return
				}
			}
		}()
	}
	var first error
	for range readers {
		if err := <-errs; first == nil {
			first = err
		}
	}
	return first
}
