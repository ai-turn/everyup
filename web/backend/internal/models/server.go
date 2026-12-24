package models

import "time"

// Server owns the directly configured targets: uptime monitors, apps and at
// most one infrastructure resource. Its name is unique overall (case-insensitive, trimmed).
type Server struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description,omitempty"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
	// Maintenance is the window that covers the whole server right now (점검 중), if any. Only the read
	// handlers fill it. A window that picked just some of the server's monitors is not here.
	Maintenance *ActiveMaintenance `json:"maintenance,omitempty"`
}
