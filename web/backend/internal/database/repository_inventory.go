package database

import (
	"cmp"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/aiturn/everyup/internal/inventory"
	"github.com/aiturn/everyup/internal/models"
)

// InventoryRepository stores what the 버전 screen shows.
type InventoryRepository struct{}

func NewInventoryRepository() *InventoryRepository { return &InventoryRepository{} }

// silentAfter is when a list is too old to be taken for today's. Lists arrive at least once an hour.
const silentAfter = 24 * time.Hour

// Replace stores the whole list of one Docker Collector or infrastructure connection (one of the ids is
// ""). An unchanged list only moves the time.
func (r *InventoryRepository) Replace(agentID, hostID string, items []inventory.Item, digest string) error {
	source := "agent:" + agentID
	if hostID != "" {
		source = "infra:" + hostID
	}
	now := time.Now().UTC()
	return Transaction(func(tx *sql.Tx) error {
		var stored string
		err := tx.QueryRow(`SELECT digest FROM inventory_reports WHERE source = ?`, source).Scan(&stored)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO inventory_reports (source, agent_id, host_id, digest, collected_at)
			VALUES (?, NULLIF(?, ''), NULLIF(?, ''), ?, ?)
			ON CONFLICT(source) DO UPDATE SET digest = excluded.digest, collected_at = excluded.collected_at`,
			source, agentID, hostID, digest, now); err != nil {
			return err
		}
		if stored == digest {
			return nil
		}
		if _, err := tx.Exec(`DELETE FROM inventory_items WHERE source = ?`, source); err != nil {
			return err
		}
		// OR IGNORE: two names of one program (ASPNET_VERSION, DOTNET_VERSION) can become the same line.
		insert, err := tx.Prepare(`INSERT OR IGNORE INTO inventory_items (source, container, kind, name, version, origin, terms, main)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
		if err != nil {
			return err
		}
		defer insert.Close()
		for _, item := range items {
			if _, err := insert.Exec(source, item.Container, item.Kind, item.Name, item.Version, item.Source, item.Terms, boolInt(item.Main)); err != nil {
				return err
			}
		}
		return nil
	})
}

func deleteInventoryTx(tx *sql.Tx, source, owner string) error {
	if _, err := tx.Exec(`DELETE FROM inventory_reports WHERE source = ?`, source); err != nil { // its items cascade
		return err
	}
	_, err := tx.Exec(`DELETE FROM app_runtimes WHERE owner = ?`, owner)
	return err
}

// ── Language runtimes (OpenTelemetry) ────────────────────────────────────────

const (
	// Every batch of telemetry names the runtime; it is written down this often.
	runtimeWriteEvery = 10 * time.Minute
	// A version that did not come up for this long, while another one did, was replaced.
	// ponytail: an idle instance on the older version is dropped too until it sends again.
	runtimeReplacedAfter = 30 * time.Minute
)

var runtimeWrites sync.Map // [4]string of owner, service, name and version -> time.Time

// RecordRuntime remembers the language runtime of an app (owner is its id) or of a container (owner is the
// Docker Collector's id and serviceName the container's name).
func (r *InventoryRepository) RecordRuntime(owner, serviceName, name, version string) error {
	key, now := [4]string{owner, serviceName, name, version}, time.Now().UTC()
	if last, ok := runtimeWrites.Load(key); ok && now.Sub(last.(time.Time)) < runtimeWriteEvery {
		return nil
	}
	err := Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT INTO app_runtimes (owner, service_name, name, version, seen_at) VALUES (?, ?, ?, ?, ?)
			ON CONFLICT(owner, service_name, name, version) DO UPDATE SET seen_at = excluded.seen_at`,
			owner, serviceName, name, version, now); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM app_runtimes WHERE owner = ? AND service_name = ? AND seen_at < ?`,
			owner, serviceName, now.Add(-runtimeReplacedAfter))
		return err
	})
	if err == nil {
		runtimeWrites.Store(key, now)
	}
	return err
}

// ── Entries made by hand ─────────────────────────────────────────────────────

var ErrManualVersionExists = errors.New("the same entry exists")

const manualVersionColumns = `id, name, version, COALESCE(server_id, ''), place, created_at, updated_at`

func (r *InventoryRepository) manual(where string, args ...any) ([]models.ManualVersion, error) {
	rows, err := DB.Query(`SELECT `+manualVersionColumns+` FROM manual_versions `+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var entries []models.ManualVersion
	for rows.Next() {
		var e models.ManualVersion
		if err := rows.Scan(&e.ID, &e.Name, &e.Version, &e.ServerID, &e.Place, &e.CreatedAt, &e.UpdatedAt); err != nil {
			return nil, err
		}
		entries = append(entries, e)
	}
	return entries, rows.Err()
}

// ManualByID returns nil when there is no such entry.
func (r *InventoryRepository) ManualByID(id string) (*models.ManualVersion, error) {
	entries, err := r.manual(`WHERE id = ?`, id)
	if err != nil || len(entries) == 0 {
		return nil, err
	}
	return &entries[0], nil
}

// SaveManual adds the entry or replaces the one with its id. Errors: ErrServerMissing, ErrManualVersionExists.
func (r *InventoryRepository) SaveManual(entry *models.ManualVersion) error {
	return Transaction(func(tx *sql.Tx) error {
		var serverExists, taken bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM servers WHERE id = ?), EXISTS(SELECT 1 FROM manual_versions
			WHERE id <> ? AND lower(name) = lower(?) AND version = ? AND COALESCE(server_id, '') = ? AND place = ?)`,
			entry.ServerID, entry.ID, entry.Name, entry.Version, entry.ServerID, entry.Place).Scan(&serverExists, &taken); err != nil {
			return err
		}
		if entry.ServerID != "" && !serverExists {
			return ErrServerMissing
		}
		if taken {
			return ErrManualVersionExists
		}
		_, err := tx.Exec(`INSERT INTO manual_versions (id, name, version, server_id, place, created_at, updated_at)
			VALUES (?, ?, ?, NULLIF(?, ''), ?, ?, ?)
			ON CONFLICT(id) DO UPDATE SET name = excluded.name, version = excluded.version, server_id = excluded.server_id,
				place = excluded.place, updated_at = excluded.updated_at`,
			entry.ID, entry.Name, entry.Version, entry.ServerID, entry.Place, entry.CreatedAt.UTC(), entry.UpdatedAt.UTC())
		return err
	})
}

func (r *InventoryRepository) DeleteManual(id string) error {
	_, err := DB.Exec(`DELETE FROM manual_versions WHERE id = ?`, id)
	return err
}

// ── The screen ───────────────────────────────────────────────────────────────

type inventorySource struct {
	serverID, serverName string
	agentID              string
	stale                *time.Time // when the list arrived, if that is over a day ago
	replaced             bool       // another connection of the same server still sends the server's own programs
}

// List returns the main programs, or with a search everything that has each of its words in the name, the
// version or the source package. serverID limits it to one server.
func (r *InventoryRepository) List(search, serverID string, limit int) (*models.VersionList, error) {
	words := strings.Fields(strings.ToLower(search))
	now := time.Now()
	list := &models.VersionList{Rows: []models.VersionRow{}, Silent: []models.VersionPlace{}, Unread: []models.VersionPlace{}}

	servers, err := NewServerRepository().GetAll(true)
	if err != nil {
		return nil, err
	}
	serverNames := make(map[string]string, len(servers))
	for _, server := range servers {
		serverNames[server.ID] = server.Name
	}
	sources, err := r.sources(serverNames, now)
	if err != nil {
		return nil, err
	}
	for _, server := range servers {
		if serverID != "" && server.ID != serverID {
			continue
		}
		place := models.VersionPlace{Kind: "server", Name: server.Name, ServerID: server.ID, ServerName: server.Name}
		sends := false
		for _, source := range sources {
			if source.serverID != server.ID {
				continue
			}
			if source.stale == nil {
				sends = true
			} else if place.CollectedAt == nil || source.stale.After(*place.CollectedAt) {
				place.CollectedAt = source.stale
			}
		}
		if !sends {
			list.Silent = append(list.Silent, place)
		}
	}

	containers, err := containerNames()
	if err != nil {
		return nil, err
	}
	rows := map[[2]string]*models.VersionRow{}
	add := func(name, version, origin string, place models.VersionPlace) {
		key := [2]string{name, version}
		row := rows[key]
		if row == nil {
			row = &models.VersionRow{Name: name, Version: version, Source: origin}
			rows[key] = row
		}
		if !slices.ContainsFunc(row.Places, func(p models.VersionPlace) bool {
			return p.Kind == place.Kind && p.ID == place.ID && p.ServerID == place.ServerID
		}) {
			row.Places = append(row.Places, place)
		}
	}

	query, args := `SELECT source, container, kind, name, version, origin FROM inventory_items WHERE (main = 1 OR kind = 'unread')`, []any{}
	if len(words) > 0 {
		query = `SELECT source, container, kind, name, version, origin FROM inventory_items WHERE (kind = 'unread' OR (1 = 1`
		for _, word := range words {
			like := "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(word) + "%"
			query += ` AND (name LIKE ? ESCAPE '\' OR version LIKE ? ESCAPE '\' OR origin LIKE ? ESCAPE '\' OR terms LIKE ? ESCAPE '\')`
			args = append(args, like, like, like, like)
		}
		query += `))`
	}
	err = eachRow(query, args, func(scan func(...any) error) error {
		var sourceID, container, kind, name, version, origin string
		if err := scan(&sourceID, &container, &kind, &name, &version, &origin); err != nil {
			return err
		}
		source := sources[sourceID]
		if source == nil || (serverID != "" && source.serverID != serverID) || (container == "" && source.replaced) {
			return nil
		}
		place := models.VersionPlace{Kind: "server", Name: source.serverName, ServerID: source.serverID, ServerName: source.serverName, CollectedAt: source.stale}
		if container != "" {
			place.Kind, place.ID, place.Name = "container", container, containers[[2]string{source.agentID, container}]
			if place.Name == "" {
				place.Name = strings.Replace(container, ":", "/", 1)
			}
		}
		if kind == inventory.KindUnread {
			list.Unread = append(list.Unread, place)
			return nil
		}
		add(name, version, origin, place)
		return nil
	})
	if err != nil {
		return nil, err
	}
	if err := r.runtimes(words, serverID, serverNames, now, add); err != nil {
		return nil, err
	}

	for _, row := range rows {
		slices.SortFunc(row.Places, func(a, b models.VersionPlace) int {
			return cmp.Or(cmp.Compare(a.ServerName, b.ServerName), cmp.Compare(a.Name, b.Name))
		})
		list.Rows = append(list.Rows, *row)
	}
	entries, err := r.manual(`ORDER BY created_at`)
	if err != nil {
		return nil, err
	}
	for _, entry := range entries {
		if (serverID != "" && entry.ServerID != serverID) || !matches(words, entry.Name, entry.Version) {
			continue
		}
		place := models.VersionPlace{Kind: "other", Name: entry.Place}
		if entry.ServerID != "" {
			place = models.VersionPlace{Kind: "server", Name: serverNames[entry.ServerID], ServerID: entry.ServerID, ServerName: serverNames[entry.ServerID]}
		}
		list.Rows = append(list.Rows, models.VersionRow{ID: entry.ID, Name: entry.Name, Version: entry.Version, Manual: true, Places: []models.VersionPlace{place}})
	}

	sortVersionRows(list.Rows, words)
	list.Total = len(list.Rows)
	list.Rows = list.Rows[:min(limit, len(list.Rows))]
	slices.SortFunc(list.Unread, func(a, b models.VersionPlace) int {
		return cmp.Or(cmp.Compare(a.ServerName, b.ServerName), cmp.Compare(a.Name, b.Name))
	})
	if len(words) == 0 {
		list.Packages, err = r.countPackages(sources, serverID)
	}
	return list, err
}

// sortVersionRows puts what the search names first: "openssl" before "openssl-libs" before "libssl3".
func sortVersionRows(rows []models.VersionRow, words []string) {
	rank := func(row models.VersionRow) int {
		if len(words) == 0 {
			return 0
		}
		name := strings.ToLower(row.Name)
		switch {
		case name == words[0]:
			return 0
		case strings.HasPrefix(name, words[0]):
			return 1
		case strings.Contains(name, words[0]):
			return 2
		}
		return 3
	}
	slices.SortFunc(rows, func(a, b models.VersionRow) int {
		return cmp.Or(cmp.Compare(rank(a), rank(b)), cmp.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)),
			cmp.Compare(a.Version, b.Version), cmp.Compare(a.ID, b.ID))
	})
}

func matches(words []string, fields ...string) bool {
	text := strings.ToLower(strings.Join(fields, "\n"))
	for _, word := range words {
		if !strings.Contains(text, word) {
			return false
		}
	}
	return true
}

func (r *InventoryRepository) sources(serverNames map[string]string, now time.Time) (map[string]*inventorySource, error) {
	sources := map[string]*inventorySource{}
	collected := map[string]time.Time{}
	err := eachRow(`SELECT r.source, COALESCE(a.server_id, h.server_id, ''), COALESCE(r.agent_id, ''), r.collected_at
		FROM inventory_reports r LEFT JOIN agents a ON a.id = r.agent_id LEFT JOIN hosts h ON h.id = r.host_id`, nil,
		func(scan func(...any) error) error {
			var id string
			var source inventorySource
			var at time.Time
			if err := scan(&id, &source.serverID, &source.agentID, &at); err != nil {
				return err
			}
			if source.serverName = serverNames[source.serverID]; source.serverName == "" {
				return nil
			}
			if now.Sub(at) > silentAfter {
				source.stale = &at
			}
			sources[id], collected[id] = &source, at
			return nil
		})
	for id, source := range sources {
		for otherID, other := range sources {
			// Both can be installed on one server. The one that stopped still has the versions of that day.
			if source.stale != nil && other.serverID == source.serverID && collected[otherID].After(collected[id]) {
				source.replaced = true
			}
		}
	}
	return sources, err
}

func (r *InventoryRepository) runtimes(words []string, serverID string, serverNames map[string]string, now time.Time,
	add func(name, version, origin string, place models.VersionPlace)) error {
	return eachRow(`SELECT t.name, t.version, t.seen_at, COALESCE(o.id, ''), COALESCE(s.key, ''), COALESCE(o.name, s.name),
			COALESCE(o.server_id, a.server_id, '')
		FROM app_runtimes t
		LEFT JOIN observed_services o ON o.id = t.owner
		LEFT JOIN agents a ON a.id = t.owner
		LEFT JOIN agent_services s ON s.agent_id = t.owner AND s.name = t.service_name
		WHERE o.id IS NOT NULL OR s.key IS NOT NULL`, nil, func(scan func(...any) error) error {
		var name, version, appID, key string
		var place models.VersionPlace
		var seen time.Time
		if err := scan(&name, &version, &seen, &appID, &key, &place.Name, &place.ServerID); err != nil {
			return err
		}
		if place.ServerName = serverNames[place.ServerID]; place.ServerName == "" || (serverID != "" && place.ServerID != serverID) ||
			!matches(words, name, version, inventory.RuntimeTerms(name)) {
			return nil
		}
		if place.Kind, place.ID = "app", appID; appID == "" {
			place.Kind, place.ID = "container", key
		}
		if now.Sub(seen) > silentAfter {
			place.CollectedAt = &seen
		}
		add(name, version, "", place)
		return nil
	})
}

// countPackages counts what only a search shows, the same package in the same version once.
func (r *InventoryRepository) countPackages(sources map[string]*inventorySource, serverID string) (int, error) {
	args := []any{}
	for id, source := range sources {
		if serverID == "" || source.serverID == serverID {
			args = append(args, id)
		}
	}
	if len(args) == 0 {
		return 0, nil
	}
	var count int
	err := DB.QueryRow(`SELECT COUNT(*) FROM (SELECT DISTINCT name, version FROM inventory_items
		WHERE kind = 'package' AND main = 0 AND source IN (?`+strings.Repeat(",?", len(args)-1)+`))`, args...).Scan(&count)
	return count, err
}

// containerNames returns the containers' names by Docker Collector and key.
func containerNames() (map[[2]string]string, error) {
	names := map[[2]string]string{}
	err := eachRow(`SELECT agent_id, key, name FROM agent_services`, nil, func(scan func(...any) error) error {
		var agentID, key, name string
		err := scan(&agentID, &key, &name)
		names[[2]string{agentID, key}] = name
		return err
	})
	return names, err
}

func eachRow(query string, args []any, visit func(scan func(...any) error) error) error {
	rows, err := DB.Query(query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := visit(rows.Scan); err != nil {
			return err
		}
	}
	return rows.Err()
}
