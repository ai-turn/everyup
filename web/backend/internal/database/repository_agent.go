package database

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// parseLatencyMs converts a Go duration string (e.g. "123ms", "1.5s", "400µs") to milliseconds.
// Returns float so sub-millisecond latencies (e.g. "400µs" → 0.4) survive instead of truncating to 0.
// ponytail: latency_ms column is INTEGER-affinity, but SQLite stores non-integer values as REAL — no migration needed.
func parseLatencyMs(s string) float64 {
	if s == "" {
		return 0
	}
	d, err := time.ParseDuration(s)
	if err != nil {
		return 0
	}
	return float64(d) / float64(time.Millisecond)
}

type AgentRepository struct {
	closedDays *closedDayCache
}

func NewAgentRepository() *AgentRepository {
	return &AgentRepository{closedDays: &closedDayCache{agents: map[string]*closedDays{}}}
}

func (r *AgentRepository) UpsertAgent(agent models.Agent) error {
	now := time.Now()
	if agent.LastSeenAt.IsZero() {
		agent.LastSeenAt = now
	}
	_, err := DB.Exec(`
INSERT INTO agents(id, name, version, last_seen_at, created_at, updated_at)
VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
	name = excluded.name,
	version = excluded.version,
	last_seen_at = excluded.last_seen_at,
	updated_at = excluded.updated_at`,
		agent.ID, agent.Name, agent.Version, agent.LastSeenAt, now, now)
	return err
}

// FindAgentByKeyHash looks up an active agent by SHA-256 hex of its API key.
func (r *AgentRepository) FindAgentByKeyHash(hash string) (models.Agent, bool, error) {
	var agent models.Agent
	err := DB.QueryRow(`
SELECT id, name, version, COALESCE(status,'active'), last_seen_at, created_at, updated_at
FROM agents
WHERE api_key_hash = ? AND COALESCE(status,'active') = 'active'
LIMIT 1`, hash).Scan(&agent.ID, &agent.Name, &agent.Version, &agent.Status, &agent.LastSeenAt, &agent.CreatedAt, &agent.UpdatedAt)
	if err == sql.ErrNoRows {
		return models.Agent{}, false, nil
	}
	if err != nil {
		return models.Agent{}, false, err
	}
	return agent, true, nil
}

// CreateAgent inserts a new pre-registered agent with a hashed API key (for auth)
// and the AES-encrypted key (so it can be revealed later in the UI).
func (r *AgentRepository) CreateAgent(agent models.Agent, keyHash, keyEnc string) error {
	now := time.Now()
	profile, err := encodeAgentProfile(agent.Profile)
	if err != nil {
		return err
	}
	return Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`
INSERT INTO agents(id, name, version, api_key_hash, api_key_enc, status, profile_kind, profile_capabilities, last_seen_at, created_at, updated_at)
VALUES (?, ?, '', ?, ?, 'active', ?, ?, ?, ?, ?)`,
			agent.ID, agent.Name, keyHash, keyEnc, profile.Kind, profile.Capabilities, now, now, now); err != nil {
			return err
		}
		// Every Docker environment is a server (migrateV59).
		return attachAgentServerTx(tx, agent.ID, agent.Name, now)
	})
}

// CreateAgentWithJoinCode atomically creates a project and its initial
// short-lived installer credential. The join code itself is never persisted.
//
// serverID installs the Docker Collector on an existing server (ADR 0012) instead of creating its own
// server: the server must not have a Docker Collector yet (ErrServerHasDocker). When the profile
// collects host metrics and the server has an active OpenTelemetry Collector resource, infrastructure
// (MergeInfrastructure*) keeps one source, and agent.Profile reflects the choice.
func (r *AgentRepository) CreateAgentWithJoinCode(agent *models.Agent, keyHash, keyEnc, joinCodeHash string, expiresAt time.Time, serverID, infrastructure string) error {
	now := time.Now()
	return Transaction(func(tx *sql.Tx) error {
		if serverID != "" {
			var exists bool
			if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM servers WHERE id = ?)`, serverID).Scan(&exists); err != nil {
				return err
			}
			if !exists {
				return ErrServerMissing
			}
			existing, err := dockerCollectorOfTx(tx, serverID)
			if err != nil {
				return err
			}
			if existing != nil {
				return ErrServerHasDocker
			}
			if agent.Profile.Has(models.AgentCapabilityInfrastructure) {
				active, err := otelInfrastructureActiveTx(tx, serverID)
				if err != nil {
					return err
				}
				if active {
					switch infrastructure {
					case MergeInfrastructureDocker:
						if err := stopOTelInfrastructureTx(tx, serverID); err != nil {
							return err
						}
					case MergeInfrastructureOTel:
						agent.Profile = withoutInfrastructure(agent.Profile)
					default:
						return ErrInfrastructureSourceRequired
					}
				}
			}
		}
		profile, err := encodeAgentProfile(agent.Profile)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`
INSERT INTO agents(id, name, version, api_key_hash, api_key_enc, status, profile_kind, profile_capabilities, last_seen_at, created_at, updated_at)
VALUES (?, ?, '', ?, ?, 'active', ?, ?, ?, ?, ?)`,
			agent.ID, agent.Name, keyHash, keyEnc, profile.Kind, profile.Capabilities, now, now, now); err != nil {
			return err
		}
		if serverID != "" {
			if _, err := tx.Exec(`UPDATE agents SET server_id = ? WHERE id = ?`, serverID, agent.ID); err != nil {
				return err
			}
		} else if err := attachAgentServerTx(tx, agent.ID, agent.Name, now); err != nil {
			// Every Docker environment is a server (migrateV59).
			return err
		}
		_, err = tx.Exec(`
INSERT INTO agent_join_codes(code_hash, agent_id, expires_at, created_at)
VALUES (?, ?, ?, ?)`, joinCodeHash, agent.ID, expiresAt, now)
		return err
	})
}

// IssueJoinCode replaces any still-unused code for an active Agent.
func (r *AgentRepository) IssueJoinCode(agentID, joinCodeHash string, expiresAt time.Time) error {
	return Transaction(func(tx *sql.Tx) error {
		var exists int
		if err := tx.QueryRow(`SELECT 1 FROM agents WHERE id = ? AND COALESCE(status, 'active') = 'active'`, agentID).Scan(&exists); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM agent_join_codes WHERE agent_id = ? AND used_at IS NULL`, agentID); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM agent_join_codes WHERE expires_at <= ?`, time.Now()); err != nil {
			return err
		}
		_, err := tx.Exec(`
INSERT INTO agent_join_codes(code_hash, agent_id, expires_at, created_at)
VALUES (?, ?, ?, ?)`, joinCodeHash, agentID, expiresAt, time.Now())
		return err
	})
}

type AgentInstallCredential struct {
	AgentID   string
	AgentName string
	KeyEnc    string
	Profile   models.AgentProfile
}

// ConsumeJoinCode atomically marks a valid code as used and returns the
// encrypted long-lived Agent credential needed to build the local Compose
// file. Concurrent or repeated exchanges can only succeed once.
func (r *AgentRepository) ConsumeJoinCode(joinCodeHash string, now time.Time) (AgentInstallCredential, error) {
	var credential AgentInstallCredential
	err := Transaction(func(tx *sql.Tx) error {
		result, err := tx.Exec(`
UPDATE agent_join_codes
SET used_at = ?
WHERE code_hash = ?
  AND used_at IS NULL
  AND expires_at > ?
  AND EXISTS (
	SELECT 1 FROM agents
	WHERE agents.id = agent_join_codes.agent_id
	  AND COALESCE(agents.status, 'active') = 'active'
  )`, now, joinCodeHash, now)
		if err != nil {
			return err
		}
		rows, err := result.RowsAffected()
		if err != nil {
			return err
		}
		if rows != 1 {
			return sql.ErrNoRows
		}

		var keyEnc sql.NullString
		var profileCapabilities string
		if err := tx.QueryRow(`
SELECT a.id, a.name, a.api_key_enc, COALESCE(a.profile_kind, 'all-in-one'), COALESCE(a.profile_capabilities, '[]')
FROM agent_join_codes j
JOIN agents a ON a.id = j.agent_id
WHERE j.code_hash = ?`, joinCodeHash).Scan(&credential.AgentID, &credential.AgentName, &keyEnc, &credential.Profile.Kind, &profileCapabilities); err != nil {
			return err
		}
		credential.KeyEnc = keyEnc.String
		profile, err := decodeAgentProfile(credential.Profile.Kind, profileCapabilities)
		if err != nil {
			return err
		}
		credential.Profile = profile
		return nil
	})
	return credential, err
}

// GetAgentKeyEnc returns the stored encrypted API key for an agent. found is
// false when no agent row exists; enc is "" for agents created before key
// storage was added (only the hash exists, so the key cannot be revealed).
func (r *AgentRepository) GetAgentKeyEnc(id string) (enc string, found bool, err error) {
	var keyEnc sql.NullString
	err = DB.QueryRow(`SELECT api_key_enc FROM agents WHERE id = ?`, id).Scan(&keyEnc)
	if err == sql.ErrNoRows {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	return keyEnc.String, true, nil
}

// UpdateAgentKey rotates an agent's API key (hash for auth, enc for reveal).
func (r *AgentRepository) UpdateAgentKey(id, keyHash, keyEnc string) error {
	res, err := DB.Exec(`UPDATE agents SET api_key_hash = ?, api_key_enc = ?, updated_at = ? WHERE id = ?`,
		keyHash, keyEnc, time.Now(), id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// DeactivateAgent sets an agent's status to 'inactive', preventing further enrollments.
// DeactivateAgent revokes the Docker environment and detaches its Docker Collector from the
// server. The server goes too when nothing else (monitor, app, infrastructure, database) is on it.
func (r *AgentRepository) DeactivateAgent(id string) error {
	return Transaction(func(tx *sql.Tx) error {
		var serverID sql.NullString
		if err := tx.QueryRow(`SELECT server_id FROM agents WHERE id = ?`, id).Scan(&serverID); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE agents SET status = 'inactive', server_id = NULL, updated_at = ? WHERE id = ?`, time.Now(), id); err != nil {
			return err
		}
		if err := deleteInventoryTx(tx, "agent:"+id, id); err != nil {
			return err
		}
		if err := deleteUsageHoursTx(tx, id); err != nil {
			return err
		}
		if !serverID.Valid {
			return nil
		}
		_, err := tx.Exec(`DELETE FROM servers WHERE id = ?
			AND NOT EXISTS(SELECT 1 FROM services WHERE server_id = ?)
			AND NOT EXISTS(SELECT 1 FROM observed_services WHERE server_id = ?)
			AND NOT EXISTS(SELECT 1 FROM hosts WHERE server_id = ?)
			AND NOT EXISTS(SELECT 1 FROM db_instances WHERE server_id = ?)`, serverID.String, serverID.String, serverID.String, serverID.String, serverID.String)
		return err
	})
}

func (r *AgentRepository) GetAllAgents() ([]models.Agent, error) {
	rows, err := DB.Query(`SELECT id, name, COALESCE(server_id, ''), version, COALESCE(status,'active'), last_seen_at, created_at, updated_at, COALESCE(profile_kind, 'all-in-one'), COALESCE(profile_capabilities, '[]'), COALESCE(capability_report, '{}') FROM agents WHERE COALESCE(status,'active') = 'active' ORDER BY last_seen_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	agents := make([]models.Agent, 0)
	for rows.Next() {
		var agent models.Agent
		var capabilityReport, profileCapabilities string
		if err := rows.Scan(&agent.ID, &agent.Name, &agent.ServerID, &agent.Version, &agent.Status, &agent.LastSeenAt, &agent.CreatedAt, &agent.UpdatedAt, &agent.Profile.Kind, &profileCapabilities, &capabilityReport); err != nil {
			return nil, err
		}
		profile, err := decodeAgentProfile(agent.Profile.Kind, profileCapabilities)
		if err != nil {
			return nil, fmt.Errorf("decode agent %s profile: %w", agent.ID, err)
		}
		agent.Profile = profile
		var report models.CapabilityReport
		if err := json.Unmarshal([]byte(capabilityReport), &report); err != nil {
			return nil, fmt.Errorf("decode agent %s capability report: %w", agent.ID, err)
		}
		if !report.CheckedAt.IsZero() {
			agent.Capabilities = &report
		}
		agents = append(agents, agent)
	}
	return agents, rows.Err()
}

type storedAgentProfile struct {
	Kind         string
	Capabilities string
}

func encodeAgentProfile(profile models.AgentProfile) (storedAgentProfile, error) {
	if profile.Kind == "" {
		profile = models.DefaultAgentProfile()
	}
	data, err := json.Marshal(profile.Capabilities)
	if err != nil {
		return storedAgentProfile{}, err
	}
	return storedAgentProfile{Kind: profile.Kind, Capabilities: string(data)}, nil
}

func decodeAgentProfile(kind, capabilities string) (models.AgentProfile, error) {
	if kind == "" || kind == models.AgentProfileAllInOne {
		if capabilities == "" || capabilities == "[]" {
			return models.DefaultAgentProfile(), nil
		}
	}
	var enabled []string
	if err := json.Unmarshal([]byte(capabilities), &enabled); err != nil {
		return models.AgentProfile{}, err
	}
	return models.AgentProfile{Kind: kind, Capabilities: enabled}, nil
}

// UpdateCapabilityReport persists diagnostics independently from the service
// rows so older Agents that omit the report remain wire-compatible.
func (r *AgentRepository) UpdateCapabilityReport(agentID string, report models.CapabilityReport) error {
	data, err := json.Marshal(report)
	if err != nil {
		return err
	}
	result, err := DB.Exec(`UPDATE agents SET capability_report = ?, updated_at = ? WHERE id = ?`, string(data), time.Now(), agentID)
	if err != nil {
		return err
	}
	rows, _ := result.RowsAffected()
	if rows == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// HostCapacity is the cores and memory (bytes) of a Docker Collector's host, 0 when unknown.
func (r *AgentRepository) HostCapacity(agentID string) (cores int, memory int64, err error) {
	err = DB.QueryRow(`SELECT COALESCE(json_extract(capability_report, '$.host.cpuCores'), 0), COALESCE(json_extract(capability_report, '$.host.memoryTotal'), 0)
		FROM agents WHERE id = ?`, agentID).Scan(&cores, &memory)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, 0, nil
	}
	return cores, memory, err
}

// UpsertServices stores one sync. A container that keeps restarting is marked down in services itself,
// so the caller judges its alert rules on the same verdict (judgeRestarts).
func (r *AgentRepository) UpsertServices(agentID string, observedAt time.Time, services []models.AgentService) error {
	if observedAt.IsZero() {
		observedAt = time.Now()
	}
	// The Collector sends times in its own zone. Times are stored as text and compared with text in the
	// server's zone, and the driver cannot read back a zone without a name ("+0900 +0900").
	observedAt = observedAt.Local()
	// After the commit, also on error: forgetting a count is always safe.
	defer r.closedDays.forgetIfClosed(agentID, observedAt)
	return Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?`, observedAt, time.Now(), agentID); err != nil {
			return err
		}
		for i := range services {
			rises, err := judgeRestarts(tx, agentID, &services[i], observedAt)
			if err != nil {
				return err
			}
			service := services[i]
			if service.UpdatedAt.IsZero() {
				service.UpdatedAt = observedAt
			}
			service.UpdatedAt, service.StartedAt = service.UpdatedAt.Local(), service.StartedAt.Local()
			if err := recordDeploy(tx, agentID, service); err != nil {
				return err
			}
			if _, err := tx.Exec(`
INSERT INTO agent_services(agent_id, key, name, check_type, endpoint, runtime, image, restart_count, cpu_limit, memory_limit, started_at, healthy, seen, silenced, last_error, last_status, last_latency, updated_at, observed_at, restart_rises)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(agent_id, key) DO UPDATE SET
	name = excluded.name,
	check_type = excluded.check_type,
	endpoint = excluded.endpoint,
	runtime = excluded.runtime,
	image = excluded.image,
	restart_count = excluded.restart_count,
	cpu_limit = excluded.cpu_limit,
	memory_limit = excluded.memory_limit,
	started_at = excluded.started_at,
	healthy = excluded.healthy,
	seen = excluded.seen,
	silenced = excluded.silenced,
	last_error = excluded.last_error,
	last_status = excluded.last_status,
	last_latency = excluded.last_latency,
	updated_at = excluded.updated_at,
	observed_at = excluded.observed_at,
	restart_rises = excluded.restart_rises,
	down_since = CASE WHEN excluded.healthy = 1 THEN NULL ELSE agent_services.down_since END`,
				agentID, service.Key, service.Name, service.CheckType, service.Endpoint, service.Runtime, service.Image, service.RestartCount, service.CPULimit, service.MemoryLimit, nullableTime(service.StartedAt), boolInt(service.Healthy), boolInt(service.Seen),
				boolInt(service.Silenced), service.LastError, service.LastStatus, service.LastLatency, service.UpdatedAt, observedAt, rises); err != nil {
				return err
			}
			// Record each sync as a history point for time-series charts.
			if _, err := tx.Exec(`
INSERT INTO agent_service_history(agent_id, key, healthy, latency_ms, recorded_at)
VALUES (?, ?, ?, ?, ?)`,
				agentID, service.Key, boolInt(service.Healthy), parseLatencyMs(service.LastLatency), observedAt); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(fillDownSince+` AND agent_id = ?`, agentID); err != nil {
			return err
		}
		// Remove services that are no longer in the agent's current list.
		if len(services) > 0 {
			placeholders := make([]string, len(services))
			args := make([]interface{}, 0, 1+len(services))
			args = append(args, agentID)
			for i, s := range services {
				placeholders[i] = "?"
				args = append(args, s.Key)
			}
			q := fmt.Sprintf(
				"DELETE FROM agent_services WHERE agent_id = ? AND key NOT IN (%s)",
				strings.Join(placeholders, ", "),
			)
			if _, err := tx.Exec(q, args...); err != nil {
				return err
			}
		}
		return nil
	})
}

// AgentEventDeploy marks a service rollout on charts and AgentEventRestart a crash that Docker restarted;
// written by recordDeploy.
const (
	AgentEventDeploy  = "deploy"
	AgentEventRestart = "restart"
)

// recordDeploy compares a service snapshot with the stored row and logs an event when the container
// was rolled out again or restarted. Restarts within one sync leave one event, of the latest.
// ponytail: a rollout that lands between two syncs where the service drops out
// of the snapshot is seen as a new service and not marked.
func recordDeploy(tx *sql.Tx, agentID string, cur models.AgentService) error {
	var prevImage string
	var prevStarted sql.NullTime
	var prevRestarts int
	err := tx.QueryRow(`SELECT image, started_at, restart_count FROM agent_services WHERE agent_id = ? AND key = ?`,
		agentID, cur.Key).Scan(&prevImage, &prevStarted, &prevRestarts)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	kind := AgentEventDeploy
	if !isDeploy(prevImage, prevStarted.Time, prevRestarts, cur) {
		if prevStarted.Time.IsZero() || cur.StartedAt.IsZero() || cur.RestartCount <= prevRestarts {
			return nil
		}
		kind = AgentEventRestart
	}
	metadata, _ := json.Marshal(map[string]string{"image": cur.Image, "previousImage": prevImage})
	// Local, like every other event: SQLite compares times as text, so mixed zones would sort hours apart.
	at := cur.StartedAt.Local()
	_, err = tx.Exec(`
INSERT INTO agent_events(agent_id, time, type, service_name, target_key, message, metadata_json, created_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		agentID, at, kind, cur.Name, cur.Key, cur.Image, string(metadata), time.Now())
	return err
}

// isDeploy reports whether a container was rolled out again rather than kept:
// its image ref changed, or it started again without Docker counting a restart
// (recreated, e.g. `compose up` of a re-pulled tag, or restarted by hand).
// Crash restarts bump RestartCount — they are symptoms, not changes.
func isDeploy(prevImage string, prevStarted time.Time, prevRestarts int, cur models.AgentService) bool {
	if prevStarted.IsZero() || cur.StartedAt.IsZero() {
		return false // first container sighting, or not a container
	}
	if cur.Image != prevImage {
		return true
	}
	restarted := !cur.StartedAt.Truncate(time.Second).Equal(prevStarted.Truncate(time.Second))
	return restarted && cur.RestartCount <= prevRestarts
}

// GetDeploys returns deploy events since from, oldest first; beyond 500 the
// most recent ones are kept. An empty key covers every service of the agent.
// restarts adds the crashes that Docker restarted.
func (r *AgentRepository) GetDeploys(agentID, key string, from, to time.Time, restarts bool) ([]models.AgentEvent, error) {
	query := `
SELECT id, agent_id, time, type, service_name, target_key, message, metadata_json, created_at
FROM agent_events WHERE agent_id = ? AND type IN (?, ?) AND time >= ? AND time <= ?`
	also := AgentEventDeploy
	if restarts {
		also = AgentEventRestart
	}
	args := []interface{}{agentID, AgentEventDeploy, also, from.Local(), to.Local()}
	if key != "" {
		query += " AND target_key = ?"
		args = append(args, key)
	}
	rows, err := DB.Query(query+" ORDER BY time DESC, id DESC LIMIT 500", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	events := make([]models.AgentEvent, 0)
	for rows.Next() {
		var event models.AgentEvent
		var metadata string
		if err := rows.Scan(&event.ID, &event.AgentID, &event.Time, &event.Type, &event.ServiceName, &event.TargetKey, &event.Message, &metadata, &event.CreatedAt); err != nil {
			return nil, err
		}
		if metadata != "" {
			_ = json.Unmarshal([]byte(metadata), &event.Metadata)
		}
		events = append(events, event)
	}
	slices.Reverse(events)
	return events, rows.Err()
}

func (r *AgentRepository) DeleteService(agentID, key string) error {
	_, err := DB.Exec(`DELETE FROM agent_services WHERE agent_id = ? AND key = ?`, agentID, key)
	return err
}

func (r *AgentRepository) GetServices(agentID string) ([]models.AgentService, error) {
	rows, err := DB.Query(`
SELECT agent_id, key, name, check_type, endpoint, runtime, image, restart_count, cpu_limit, memory_limit, started_at, healthy, seen, silenced, last_error, last_status, last_latency, updated_at, observed_at
FROM agent_services WHERE agent_id = ? ORDER BY name`, agentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	services := make([]models.AgentService, 0)
	for rows.Next() {
		var service models.AgentService
		var healthy, seen, silenced int
		var startedAt sql.NullTime
		if err := rows.Scan(&service.AgentID, &service.Key, &service.Name, &service.CheckType, &service.Endpoint, &service.Runtime,
			&service.Image, &service.RestartCount, &service.CPULimit, &service.MemoryLimit, &startedAt,
			&healthy, &seen, &silenced, &service.LastError, &service.LastStatus, &service.LastLatency, &service.UpdatedAt, &service.ObservedAt); err != nil {
			return nil, err
		}
		service.StartedAt = startedAt.Time
		service.Healthy = healthy == 1
		service.Seen = seen == 1
		service.Silenced = silenced == 1
		services = append(services, service)
	}
	return services, rows.Err()
}

// ServiceKeyByName returns the key of the container that telemetry names, or "" when the Collector does
// not report one. Of several with the same name it picks the one reported last.
func (r *AgentRepository) ServiceKeyByName(agentID, name string) (key string) {
	_ = DB.QueryRow(`SELECT key FROM agent_services WHERE agent_id = ? AND name = ? ORDER BY observed_at DESC, key LIMIT 1`, agentID, name).Scan(&key)
	return key
}

func (r *AgentRepository) GetServiceByKey(agentID, key string) (*models.AgentService, error) {
	var service models.AgentService
	var healthy, seen, silenced int
	var startedAt sql.NullTime
	err := DB.QueryRow(`
SELECT agent_id, key, name, check_type, endpoint, runtime, image, restart_count, cpu_limit, memory_limit, started_at, healthy, seen, silenced, last_error, last_status, last_latency, updated_at, observed_at
FROM agent_services WHERE agent_id = ? AND key = ?`, agentID, key).Scan(
		&service.AgentID, &service.Key, &service.Name, &service.CheckType, &service.Endpoint, &service.Runtime,
		&service.Image, &service.RestartCount, &service.CPULimit, &service.MemoryLimit, &startedAt,
		&healthy, &seen, &silenced, &service.LastError, &service.LastStatus, &service.LastLatency, &service.UpdatedAt, &service.ObservedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	service.StartedAt = startedAt.Time
	service.Healthy = healthy == 1
	service.Seen = seen == 1
	service.Silenced = silenced == 1
	return &service, nil
}

// LogLevelFilterByName returns the per-service ingest log-level filter for the
// agent service whose name matches the OTLP service.name. Stored as CSV on
// agent_services; empty/missing = accept all levels. UpsertServices never writes
// this column, so a user-set filter survives agent re-syncs.
func (r *AgentRepository) LogLevelFilterByName(agentID, name string) []models.LogLevel {
	var csv string
	err := DB.QueryRow(
		`SELECT log_level_filter FROM agent_services WHERE agent_id = ? AND name = ? LIMIT 1`,
		agentID, name,
	).Scan(&csv)
	if err != nil || strings.TrimSpace(csv) == "" {
		return nil
	}
	parts := strings.Split(csv, ",")
	levels := make([]models.LogLevel, 0, len(parts))
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" {
			levels = append(levels, models.LogLevel(p))
		}
	}
	return levels
}

// GetLogLevelFilterByKey returns the per-service ingest filter as a level list,
// addressed by (agent_id, key) — the unit the UI edits. Empty = accept all.
func (r *AgentRepository) GetLogLevelFilterByKey(agentID, key string) ([]string, error) {
	var csv string
	err := DB.QueryRow(
		`SELECT log_level_filter FROM agent_services WHERE agent_id = ? AND key = ?`,
		agentID, key,
	).Scan(&csv)
	if err == sql.ErrNoRows {
		return []string{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := make([]string, 0)
	for _, p := range strings.Split(csv, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out, nil
}

// SetLogLevelFilter persists the per-service ingest filter (CSV; empty = accept all).
func (r *AgentRepository) SetLogLevelFilter(agentID, key, csv string) error {
	_, err := DB.Exec(
		`UPDATE agent_services SET log_level_filter = ? WHERE agent_id = ? AND key = ?`,
		csv, agentID, key,
	)
	return err
}

func (r *AgentRepository) InsertEvents(agentID string, events []models.AgentEvent) error {
	if len(events) == 0 {
		return nil
	}
	now := time.Now()
	return Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?`, now, now, agentID); err != nil {
			return err
		}
		for _, event := range events {
			if event.Time.IsZero() {
				event.Time = now
			}
			metadata, err := json.Marshal(event.Metadata)
			if err != nil {
				return err
			}
			if _, err := tx.Exec(`
INSERT INTO agent_events(agent_id, time, type, service_name, target_key, message, metadata_json, created_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				agentID, event.Time.Local(), event.Type, event.ServiceName, event.TargetKey, event.Message, string(metadata), now); err != nil {
				return err
			}
		}
		return nil
	})
}

// containerEvents keeps what happened to the containers and leaves out what a Docker Collector writes
// about itself (agent_started, web_services_sync_failed and so on): the lists show the last eight, and
// those would fill them.
//
// It also leaves out the alert_sent events a Docker Collector writes again and again (every
// EVERYUP_ALERT_COOLDOWN_SECONDS) while a container stays down: those with nothing healthy since the
// previous one. Leaving them out in the query keeps the start of a long outage within the limit. The
// healthy check covers a container that was removed while down and came back: it gets no recovery_sent.
// Both times are the Collector's clock.
const containerEvents = ` AND e.type IN ('alert_sent', 'recovery_sent', 'deploy') AND NOT (e.type = 'alert_sent' AND e.target_key <> 'host:metrics' AND EXISTS (
	SELECT 1 FROM agent_events p
	WHERE p.id = (SELECT id FROM agent_events
			WHERE agent_id = e.agent_id AND target_key = e.target_key AND type IN ('alert_sent', 'recovery_sent') AND time < e.time
			ORDER BY time DESC LIMIT 1)
		AND p.type = 'alert_sent'
		AND NOT EXISTS (SELECT 1 FROM agent_service_history h
			WHERE h.agent_id = e.agent_id AND h.key = e.target_key AND h.healthy = 1 AND h.recorded_at > p.time AND h.recorded_at < e.time)))`

func (r *AgentRepository) GetEvents(agentID string, limit int) ([]models.AgentEvent, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	rows, err := DB.Query(`
SELECT id, agent_id, time, type, service_name, target_key, message, metadata_json, created_at
FROM agent_events e WHERE agent_id = ?`+containerEvents+` ORDER BY time DESC LIMIT ?`, agentID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	events := make([]models.AgentEvent, 0)
	for rows.Next() {
		var event models.AgentEvent
		var metadata string
		if err := rows.Scan(&event.ID, &event.AgentID, &event.Time, &event.Type, &event.ServiceName, &event.TargetKey, &event.Message, &metadata, &event.CreatedAt); err != nil {
			return nil, err
		}
		if metadata != "" {
			_ = json.Unmarshal([]byte(metadata), &event.Metadata)
		}
		events = append(events, event)
	}
	return events, rows.Err()
}

// fillDownSince sets the start of each outage that has none yet: the first check after the last
// healthy one, however long ago. It reads the outage's checks, so it runs once per outage
// (on the sync that reports it, or on upgrade), never when the list is read.
const fillDownSince = `
UPDATE agent_services SET down_since = (
	SELECT h.recorded_at FROM agent_service_history h
	WHERE h.agent_id = agent_services.agent_id AND h.key = agent_services.key AND h.recorded_at > COALESCE((
		SELECT ok.recorded_at FROM agent_service_history ok
		WHERE ok.agent_id = agent_services.agent_id AND ok.key = agent_services.key AND ok.healthy = 1
		ORDER BY ok.recorded_at DESC LIMIT 1), '')
	ORDER BY h.recorded_at LIMIT 1)
WHERE healthy = 0 AND down_since IS NULL`

// OutageAfterHealthy returns when an unhealthy service went down and its last error. ok is false when
// it has been down for as long as it has been watched: down_since is the first check after the last
// healthy one, so any earlier check means it was up before.
func (r *AgentRepository) OutageAfterHealthy(agentID, key string) (since time.Time, lastError string, ok bool, err error) {
	var start sql.NullTime
	err = DB.QueryRow(`SELECT down_since, last_error, EXISTS(
			SELECT 1 FROM agent_service_history h
			WHERE h.agent_id = s.agent_id AND h.key = s.key AND h.recorded_at < s.down_since)
		FROM agent_services s WHERE agent_id = ? AND key = ? AND healthy = 0`, agentID, key).Scan(&start, &lastError, &ok)
	if err == sql.ErrNoRows {
		return since, "", false, nil
	}
	return start.Time, lastError, ok && start.Valid, err
}

// openOutageStarts returns when each currently unhealthy service went down, keyed by (agent_id, key).
func (r *AgentRepository) openOutageStarts() (map[[2]string]time.Time, error) {
	rows, err := DB.Query(`SELECT agent_id, key, down_since FROM agent_services WHERE healthy = 0`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	starts := map[[2]string]time.Time{}
	for rows.Next() {
		var id [2]string
		var start sql.NullTime
		if err := rows.Scan(&id[0], &id[1], &start); err != nil {
			return nil, err
		}
		if start.Valid {
			starts[id] = start.Time
		}
	}
	return starts, rows.Err()
}

// GetAllServicesFlat returns all agent services joined with agent name for list views.
func (r *AgentRepository) GetAllServicesFlat() ([]models.AgentServiceFlat, error) {
	// Read before the list query: never query inside an open rows loop (SetMaxOpenConns(1)).
	outages, err := r.openOutageStarts()
	if err != nil {
		return nil, err
	}
	now := time.Now()
	rows, err := DB.Query(`
SELECT s.agent_id, s.key, s.name, s.check_type, s.endpoint, s.runtime, s.image, s.restart_count, s.cpu_limit, s.memory_limit, s.started_at, s.healthy, s.seen, s.silenced,
       s.last_error, s.last_status, s.last_latency, s.updated_at, s.observed_at, a.name
FROM agent_services s
JOIN agents a ON a.id = s.agent_id
WHERE COALESCE(a.status,'active') = 'active'
ORDER BY a.name, s.name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]models.AgentServiceFlat, 0)
	for rows.Next() {
		var f models.AgentServiceFlat
		var healthy, seen, silenced int
		var startedAt sql.NullTime
		if err := rows.Scan(
			&f.AgentID, &f.Key, &f.Name, &f.CheckType, &f.Endpoint, &f.Runtime,
			&f.Image, &f.RestartCount, &f.CPULimit, &f.MemoryLimit, &startedAt,
			&healthy, &seen, &silenced,
			&f.LastError, &f.LastStatus, &f.LastLatency,
			&f.UpdatedAt, &f.ObservedAt, &f.AgentName,
		); err != nil {
			return nil, err
		}
		f.StartedAt = startedAt.Time
		f.Healthy = healthy == 1
		f.Seen = seen == 1
		f.Silenced = silenced == 1
		if start, ok := outages[[2]string{f.AgentID, f.Key}]; ok && !f.Healthy {
			sec := int64(now.Sub(start).Seconds())
			f.OutageSec = &sec
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

// GetServiceHistoryBuckets returns time-bucketed history points for response-time charts.
// Records are fetched raw then bucketed in Go to avoid complex SQLite time math.
// The p95s come from the raw healthy checks, like the monitor's GetHistoryBuckets.
func (r *AgentRepository) GetServiceHistoryBuckets(agentID, key string, from, to time.Time, bucketDur time.Duration) (models.ResponseHistory, error) {
	rows, err := Reader.Query(`
SELECT healthy, latency_ms, recorded_at
FROM agent_service_history
WHERE agent_id = ? AND key = ? AND recorded_at >= ? AND recorded_at <= ?
ORDER BY recorded_at`,
		agentID, key, from.Local(), to.Local())
	if err != nil {
		return models.ResponseHistory{}, err
	}
	defer rows.Close()

	type raw struct {
		healthy    int
		latencyMs  float64
		recordedAt time.Time
	}
	var records []raw
	for rows.Next() {
		var r raw
		if err := rows.Scan(&r.healthy, &r.latencyMs, &r.recordedAt); err != nil {
			return models.ResponseHistory{}, err
		}
		records = append(records, r)
	}
	if err := rows.Err(); err != nil {
		return models.ResponseHistory{}, err
	}

	if len(records) == 0 {
		return models.ResponseHistory{StepSeconds: int(bucketDur / time.Second), Points: []models.ServiceHistoryPoint{}}, nil
	}

	// Bucket by truncating to the nearest N-minute interval.
	type bucket struct {
		sumLatency float64
		healthy    int
		total      int
		ms         []int
	}
	var all []int
	ordered := make([]time.Time, 0)
	buckets := make(map[time.Time]*bucket)
	for _, rec := range records {
		t := rec.recordedAt.Truncate(bucketDur)
		if _, ok := buckets[t]; !ok {
			buckets[t] = &bucket{}
			ordered = append(ordered, t)
		}
		b := buckets[t]
		b.total++
		b.healthy += rec.healthy
		// A failed check's latency is time spent until giving up (often the
		// timeout), not a response time — keep it out of the average.
		if rec.healthy == 1 {
			b.sumLatency += rec.latencyMs
			ms := int(math.Round(rec.latencyMs))
			b.ms = append(b.ms, ms)
			all = append(all, ms)
		}
	}

	points := make([]models.ServiceHistoryPoint, 0, len(ordered))
	for _, t := range ordered {
		b := buckets[t]
		avgLat := 0.0
		if b.healthy > 0 {
			avgLat = b.sumLatency / float64(b.healthy)
		}
		uptimePct := 0.0
		if b.total > 0 {
			uptimePct = float64(b.healthy) * 100.0 / float64(b.total)
		}
		points = append(points, models.ServiceHistoryPoint{
			Time:      t.UTC().Format(time.RFC3339),
			LatencyMs: avgLat,
			UptimePct: uptimePct,
			Total:     b.total,
			P95Ms:     checkP95(b.ms),
		})
	}
	return models.ResponseHistory{StepSeconds: int(bucketDur / time.Second), Points: points, P95Ms: checkP95(all)}, nil
}

// GetAgentIncidents derives unhealthy episodes per service from
// agent_service_history: a run of healthy=0 checks is one incident, closed by
// the first healthy check after it. Newest first, capped at limit. An episode that
// began before the window keeps its real start, like uptime incidents do.
func (r *AgentRepository) GetAgentIncidents(agentID string, from, to time.Time, limit int) ([]models.AgentIncident, error) {
	return r.agentIncidents(agentID, from, to, limit)
}

// GetAllAgentIncidents applies the same derivation across every agent. Episodes
// are grouped by (agent_id, key), not key alone — the same service key can exist
// under two agents, and merging them would invent one long fake outage.
func (r *AgentRepository) GetAllAgentIncidents(from, to time.Time, limit int) ([]models.AgentIncident, error) {
	return r.agentIncidents("", from, to, limit)
}

// agentIncidents is the shared derivation; agentID == "" scans every agent.
func (r *AgentRepository) agentIncidents(agentID string, from, to time.Time, limit int) ([]models.AgentIncident, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	outages, err := r.openOutageStarts()
	if err != nil {
		return nil, err
	}
	targets, args := checkTargets(agentID, "")
	since := from.Local()
	// Only failed checks are read; next_id tells whether the check after one failed too. An open
	// outage can hold months of failures, so it contributes just its latest one (down_since has its start).
	rows, err := DB.Query(targets+`,
f(agent_id, key, name, id, recorded_at) AS (
	SELECT k.agent_id, k.key, s.name, h.id, h.recorded_at
	FROM k LEFT JOIN agent_services s ON s.agent_id = k.agent_id AND s.key = k.key
	CROSS JOIN agent_service_history h INDEXED BY idx_ash_failed
	WHERE h.healthy = 0 AND h.agent_id = k.agent_id AND h.key = k.key
	  AND h.recorded_at >= ? AND h.recorded_at < COALESCE(s.down_since, '~')
	UNION ALL
	SELECT s.agent_id, s.key, s.name, h.id, h.recorded_at
	FROM agent_services s CROSS JOIN agent_service_history h ON h.id = (
		SELECT l.id FROM agent_service_history l INDEXED BY idx_ash_failed
		WHERE l.healthy = 0 AND l.agent_id = s.agent_id AND l.key = s.key
		ORDER BY l.recorded_at DESC, l.id LIMIT 1)
	WHERE s.down_since IS NOT NULL AND s.agent_id IN (SELECT agent_id FROM k) AND h.recorded_at >= ?
)
SELECT f.agent_id, COALESCE(a.server_id, ''), f.key, COALESCE(f.name, f.key), f.id, f.recorded_at, (
	SELECT n.id FROM agent_service_history n INDEXED BY idx_ash_agent_key_time
	WHERE n.agent_id = f.agent_id AND n.key = f.key AND n.recorded_at > f.recorded_at
	ORDER BY n.recorded_at, n.id DESC LIMIT 1)
FROM f LEFT JOIN agents a ON a.id = f.agent_id
ORDER BY f.agent_id, f.key, f.recorded_at, f.id DESC`, append(args, since, since)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	// episode is one run of failed checks; endID is the healthy check that closed it.
	type episode struct {
		models.AgentIncident
		endID sql.NullInt64
	}
	incidents := make([]episode, 0)
	for rows.Next() {
		var in models.AgentIncident
		var id int64
		var next sql.NullInt64
		if err := rows.Scan(&in.AgentID, &in.ServerID, &in.Key, &in.ServiceName, &id, &in.StartedAt, &next); err != nil {
			return nil, err
		}
		if n := len(incidents) - 1; n >= 0 {
			last := &incidents[n]
			// The same run: this is the check after the last one, or a duplicate report of it.
			if last.AgentID == in.AgentID && last.Key == in.Key && (!last.endID.Valid || last.endID.Int64 == id || last.endID == next) {
				last.endID = next
				continue
			}
		}
		incidents = append(incidents, episode{in, next})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	now := time.Now()
	for i := range incidents {
		if incidents[i].endID.Valid {
			continue
		}
		incidents[i].Active = true
		if start, ok := outages[[2]string{incidents[i].AgentID, incidents[i].Key}]; ok {
			incidents[i].StartedAt = start
		}
	}
	// Read to the end, not to the window's, to tell when an episode in it ended.
	incidents = slices.DeleteFunc(incidents, func(in episode) bool { return in.StartedAt.After(to) })
	sort.Slice(incidents, func(i, j int) bool { return incidents[i].StartedAt.After(incidents[j].StartedAt) })
	if len(incidents) > limit {
		incidents = incidents[:limit]
	}
	out := make([]models.AgentIncident, 0, len(incidents))
	for _, in := range incidents {
		if _, known := outages[[2]string{in.AgentID, in.Key}]; !known || in.endID.Valid {
			// The first failure of its run: the one after the last healthy check before it.
			if err := DB.QueryRow(`SELECT recorded_at FROM agent_service_history INDEXED BY idx_ash_failed
				WHERE healthy = 0 AND agent_id = ?1 AND key = ?2 AND recorded_at <= ?3 AND recorded_at > COALESCE((
					SELECT recorded_at FROM agent_service_history INDEXED BY idx_ash_agent_key_time
					WHERE agent_id = ?1 AND key = ?2 AND recorded_at < ?3 AND healthy = 1 ORDER BY recorded_at DESC LIMIT 1), '')
				ORDER BY recorded_at LIMIT 1`, in.AgentID, in.Key, in.StartedAt.Local()).Scan(&in.StartedAt); err != nil && err != sql.ErrNoRows {
				return nil, err // no rows: the time is stored in another zone, and the text of this one is not found
			}
		}
		if in.endID.Valid {
			var ended time.Time
			if err := DB.QueryRow(`SELECT recorded_at FROM agent_service_history WHERE id = ?`, in.endID.Int64).Scan(&ended); err != nil {
				return nil, err
			}
			in.EndedAt = &ended
			in.DurationSec = int64(ended.Sub(in.StartedAt).Seconds())
		} else {
			in.DurationSec = int64(now.Sub(in.StartedAt).Seconds())
		}
		out = append(out, in.AgentIncident)
	}
	return out, nil
}

// GetServiceKeyEvents returns agent_events filtered to a specific service key.
func (r *AgentRepository) GetServiceKeyEvents(agentID, key string, limit int) ([]models.AgentEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := DB.Query(`
SELECT id, agent_id, time, type, service_name, target_key, message, metadata_json, created_at
FROM agent_events e
WHERE agent_id = ? AND target_key = ?`+containerEvents+`
ORDER BY time DESC LIMIT ?`,
		agentID, key, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	events := make([]models.AgentEvent, 0)
	for rows.Next() {
		var event models.AgentEvent
		var metadata string
		if err := rows.Scan(&event.ID, &event.AgentID, &event.Time, &event.Type, &event.ServiceName, &event.TargetKey, &event.Message, &metadata, &event.CreatedAt); err != nil {
			return nil, err
		}
		if metadata != "" {
			_ = json.Unmarshal([]byte(metadata), &event.Metadata)
		}
		events = append(events, event)
	}
	return events, rows.Err()
}

func boolInt(value bool) int {
	if value {
		return 1
	}
	return 0
}

// nullableTime stores the zero time as SQL NULL (e.g. non-container services
// have no container start time), so scans distinguish "never set" from year 1.
func nullableTime(t time.Time) interface{} {
	if t.IsZero() {
		return nil
	}
	return t
}
