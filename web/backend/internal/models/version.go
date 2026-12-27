package models

import "time"

// VersionPlace is where a program is used.
type VersionPlace struct {
	Kind       string `json:"kind"`         // server | container | app | other
	ID         string `json:"id,omitempty"` // the container's key or the app's id
	Name       string `json:"name"`         // the server's, container's or app's name, or what the user typed
	ServerID   string `json:"serverId,omitempty"`
	ServerName string `json:"serverName,omitempty"`
	// CollectedAt is only set when nothing arrived for a day: the version may have changed since.
	CollectedAt *time.Time `json:"collectedAt,omitempty"`
}

// VersionRow is one program in one version, or one entry somebody made by hand (then it has an id).
type VersionRow struct {
	ID      string         `json:"id,omitempty"`
	Name    string         `json:"name"`
	Version string         `json:"version"`
	Source  string         `json:"source,omitempty"` // the source package, when its name differs
	Manual  bool           `json:"manual"`
	Places  []VersionPlace `json:"places"`
}

// VersionList is one answer of the 버전 screen.
type VersionList struct {
	Rows  []VersionRow `json:"rows"`
	Total int          `json:"total"`
	// Packages counts what only a search shows. It is left out of a search's own answer.
	Packages int `json:"packages,omitempty"`
	// Silent are the servers that sent no list, or none for a day (then with the time of the last one).
	Silent []VersionPlace `json:"silent"`
	// Unread are the servers and containers whose packages could not be read.
	Unread []VersionPlace `json:"unread"`
}

// ManualVersion is an entry made by hand, on a server or at a place EveryUp does not know.
type ManualVersion struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Version   string    `json:"version"`
	ServerID  string    `json:"serverId,omitempty"`
	Place     string    `json:"place,omitempty"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}
