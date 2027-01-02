package database

import (
	"slices"

	"github.com/aiturn/everyup/internal/models"
)

// What an app or a Docker Collector must send for a source's rows to be shown.
var sourceSignals = map[string]struct{ signal, capability string }{
	"logs":         {"logs", "logs"},
	"api_requests": {"traces", "api"},
}

// serverScopes returns a scope for each app and container whose rows a server's screens show, with the
// narrowing of like: the apps on the server that are connected to send them, and the listed containers of
// its Docker Collector when that collects them. So the server's numbers are always the sum of its targets',
// and nothing of an app that was deleted or moved to another server is among them.
func serverScopes(serverID string, like trafficScope) ([]trafficScope, error) {
	sends := sourceSignals[like.source]
	rows, err := Reader.Query(`
		SELECT o.id, '', '' FROM observed_services o JOIN direct_telemetry_connections c ON c.observed_service_id = o.id
		WHERE o.server_id = ? AND ? IN (SELECT value FROM json_each(c.signals))
		UNION
		SELECT '', a.id, s.name FROM agents a JOIN agent_services s ON s.agent_id = a.id
		WHERE a.server_id = ? AND (COALESCE(a.profile_capabilities, '') IN ('', '[]')
			OR ? IN (SELECT value FROM json_each(CASE WHEN json_valid(a.profile_capabilities) THEN a.profile_capabilities ELSE '[]' END)))
		ORDER BY 1, 2, 3`, serverID, sends.signal, serverID, sends.capability)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	scopes := []trafficScope{}
	for rows.Next() {
		scope := like
		if err := rows.Scan(&scope.serviceID, &scope.agentID, &scope.serviceName); err != nil {
			return nil, err
		}
		scopes = append(scopes, scope)
	}
	return scopes, rows.Err()
}

// scopesWith keeps the scopes that have rows of a selective narrowing, so that not every app on the server
// is asked for them. one says that they all belong to the same.
func scopesWith(scopes []trafficScope, narrowed trafficScope, one bool) ([]trafficScope, error) {
	query := "SELECT DISTINCT COALESCE(service_id, ''), COALESCE(agent_id, ''), COALESCE(service_name, '') FROM " + narrowed.source + " WHERE 1=1" + narrowed.narrow
	if one {
		query += " LIMIT 1"
	}
	rows, err := Reader.Query(query, narrowed.narrowArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var found []trafficScope
	for rows.Next() {
		var of trafficScope
		if err := rows.Scan(&of.serviceID, &of.agentID, &of.serviceName); err != nil {
			return nil, err
		}
		found = append(found, of)
	}
	return slices.DeleteFunc(scopes, func(s trafficScope) bool {
		return !slices.ContainsFunc(found, func(of trafficScope) bool {
			if s.serviceID != "" {
				return of.serviceID == s.serviceID
			}
			return of.agentID == s.agentID && of.serviceName == s.serviceName
		})
	}), rows.Err()
}

// target is the scope's app or container as the screens know it.
func (s trafficScope) target() models.TrafficTarget {
	return models.TrafficTarget{ServiceID: s.serviceID, AgentID: s.agentID, ServiceName: s.serviceName}
}
