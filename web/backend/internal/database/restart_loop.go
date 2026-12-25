package database

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// A container that keeps crashing under a restart policy is up at nearly every check, so its restarts
// decide instead. It counts as down while restartLoopSyncs syncs within restartLoopWindow saw the count
// rise. Syncs, not restarts: Docker retries at once and then ever more slowly, so an app that waits a few
// seconds for its database restarts five times within one sync and then runs.
const (
	restartLoopWindow = 15 * time.Minute
	restartLoopSyncs  = 3
)

// RestartLoopText starts the reason of a container that keeps restarting. It is a whole sentence, so
// an alert uses it as it is.
const RestartLoopText = "컨테이너가 재시작을 반복합니다"

// restartRise is one sync that saw a container's restart count rise.
type restartRise struct {
	At    time.Time `json:"at"`
	Count int       `json:"n"`
}

// migrateV87 keeps the recent rises with the container, so a Web restart does not end an ongoing loop.
func migrateV87() error {
	_, err := DB.Exec(`ALTER TABLE agent_services ADD COLUMN restart_rises TEXT NOT NULL DEFAULT ''`)
	if err != nil && !isDuplicateColumnError(err) {
		return err
	}
	return nil
}

// judgeRestarts reports a container that keeps restarting as down, in place, and returns the rises to
// store with it. Everything that follows a stopped container then follows this one too: the alert and
// its recovery, the outage history, and the screens.
func judgeRestarts(tx *sql.Tx, agentID string, cur *models.AgentService, now time.Time) (string, error) {
	var stored string
	var prevCount int
	var prevStarted, prevSeen sql.NullTime
	err := tx.QueryRow(`SELECT restart_count, started_at, observed_at, restart_rises FROM agent_services WHERE agent_id = ? AND key = ?`,
		agentID, cur.Key).Scan(&prevCount, &prevStarted, &prevSeen, &stored)
	if err == sql.ErrNoRows {
		return "", nil // first sighting: earlier restarts are not ours to date
	}
	if err != nil {
		return "", err
	}
	var rises []restartRise
	if stored != "" {
		if err := json.Unmarshal([]byte(stored), &rises); err != nil {
			return "", err
		}
	}
	// Without a start time the Collector could not inspect the container and its count means nothing.
	if !cur.StartedAt.IsZero() && prevStarted.Valid {
		switch {
		case cur.RestartCount < prevCount: // recreated, or started by hand
			rises = nil
		case cur.RestartCount > prevCount && now.Sub(prevSeen.Time) < restartLoopWindow:
			rises = append(rises, restartRise{now, cur.RestartCount - prevCount})
		}
	}
	for len(rises) > 0 && now.Sub(rises[0].At) >= restartLoopWindow {
		rises = rises[1:]
	}
	if len(rises) == 0 {
		return "", nil
	}
	finished := !cur.Healthy && models.ExitedNormally(cur.LastError)
	if len(rises) >= restartLoopSyncs && !finished {
		total := 0
		for _, rise := range rises {
			total += rise.Count
		}
		cur.Healthy = false
		cur.LastError = fmt.Sprintf("%s(%d분 동안 %d번)", RestartLoopText, int(restartLoopWindow.Minutes()), total)
	}
	out, err := json.Marshal(rises)
	return string(out), err
}
