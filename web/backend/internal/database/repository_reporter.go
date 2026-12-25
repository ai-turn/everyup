package database

import (
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// Reporter is a Collector that has reported at least once: a server's Docker Collector or its
// OpenTelemetry Collector.
type Reporter struct {
	ID       string // agents.id or hosts.id, as resource rules target it
	Server   string // server name
	Source   string // "Docker Collector" or "OpenTelemetry Collector"
	LastSeen time.Time
}

// ResourceTargetActive reports whether a resource rule's target is still there: a connected Docker
// Collector, an OpenTelemetry Collector or the Web's own host.
func ResourceTargetActive(id string) (active bool, err error) {
	err = DB.QueryRow(`SELECT EXISTS (SELECT 1 FROM agents WHERE id = ?1 AND COALESCE(status, 'active') = 'active')
		OR EXISTS (SELECT 1 FROM hosts WHERE id = ?1 AND is_active = 1)`, id).Scan(&active)
	return active, err
}

// GetReporters lists the connected Collectors that have reported. One that never did is left out: a
// Docker Collector has no version until then (its last_seen_at is the creation time), an
// OpenTelemetry Collector no last_seen_at.
func GetReporters() ([]Reporter, error) {
	var out []Reporter
	for _, q := range []struct{ source, query string }{
		{"Docker Collector", `SELECT a.id, COALESCE(s.name, a.name), a.last_seen_at FROM agents a LEFT JOIN servers s ON s.id = a.server_id
			WHERE COALESCE(a.status, 'active') = 'active' AND a.version != ''`},
		{"OpenTelemetry Collector", `SELECT h.id, COALESCE(s.name, h.name), h.last_seen_at FROM hosts h LEFT JOIN servers s ON s.id = h.server_id
			WHERE h.collector_type = '` + string(models.InfrastructureAdapterOTelCollector) + `' AND h.is_active = 1 AND h.last_seen_at IS NOT NULL`},
	} {
		rows, err := DB.Query(q.query)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			r := Reporter{Source: q.source}
			if err := rows.Scan(&r.ID, &r.Server, &r.LastSeen); err != nil {
				rows.Close()
				return nil, err
			}
			out = append(out, r)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}
