package database

import (
	"database/sql"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// StatusPageRepository stores public status pages and their ordered rows.
type StatusPageRepository struct{}

func NewStatusPageRepository() *StatusPageRepository { return &StatusPageRepository{} }

const statusPageColumns = `id, slug, name, logo IS NOT NULL, theme, timezone, published,
	show_uptime, show_incidents, show_maintenance, show_response_time, updated_at`

func scanStatusPage(row interface{ Scan(...any) error }) (*models.StatusPage, error) {
	var p models.StatusPage
	if err := row.Scan(&p.ID, &p.Slug, &p.Name, &p.HasLogo, &p.Theme, &p.Timezone, &p.Published,
		&p.ShowUptime, &p.ShowIncidents, &p.ShowMaintenance, &p.ShowResponseTime, &p.UpdatedAt); err != nil {
		return nil, err
	}
	return &p, nil
}

// List returns every page with its monitor count, oldest first.
func (r *StatusPageRepository) List() ([]models.StatusPageSummary, error) {
	rows, err := DB.Query(`
		SELECT p.id, p.slug, p.name, p.published,
		       (SELECT COUNT(*) FROM status_page_entries e WHERE e.page_id = p.id AND e.service_id IS NOT NULL)
		FROM status_pages p ORDER BY p.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]models.StatusPageSummary, 0)
	for rows.Next() {
		var s models.StatusPageSummary
		if err := rows.Scan(&s.ID, &s.Slug, &s.Name, &s.Published, &s.MonitorCount); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// Get returns a page with its rows, or sql.ErrNoRows.
func (r *StatusPageRepository) Get(id int64) (*models.StatusPage, error) {
	return r.get(`id = ?`, id)
}

// GetBySlug returns a page with its rows, or sql.ErrNoRows.
func (r *StatusPageRepository) GetBySlug(slug string) (*models.StatusPage, error) {
	return r.get(`slug = ?`, slug)
}

func (r *StatusPageRepository) get(where string, arg any) (*models.StatusPage, error) {
	p, err := scanStatusPage(DB.QueryRow(`SELECT `+statusPageColumns+` FROM status_pages WHERE `+where, arg))
	if err != nil {
		return nil, err
	}
	// The page row is fully read before this query: one connection, no nested queries.
	rows, err := DB.Query(`SELECT COALESCE(service_id, ''), name FROM status_page_entries WHERE page_id = ? ORDER BY position`, p.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	p.Entries = make([]models.StatusPageEntry, 0)
	for rows.Next() {
		var e models.StatusPageEntry
		if err := rows.Scan(&e.ServiceID, &e.Name); err != nil {
			return nil, err
		}
		p.Entries = append(p.Entries, e)
	}
	return p, rows.Err()
}

// SlugTaken reports whether another page already uses slug.
func (r *StatusPageRepository) SlugTaken(slug string, exceptID int64) (bool, error) {
	var n int
	err := DB.QueryRow(`SELECT COUNT(*) FROM status_pages WHERE slug = ? AND id != ?`, slug, exceptID).Scan(&n)
	return n > 0, err
}

// Create inserts an empty, unpublished page.
func (r *StatusPageRepository) Create(name, slug, timezone string) (int64, error) {
	now := time.Now()
	res, err := DB.Exec(`INSERT INTO status_pages (slug, name, timezone, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
		slug, name, timezone, now, now)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// Save replaces the page's settings and rows in one transaction. logo nil keeps the stored image;
// an empty slice clears it.
func (r *StatusPageRepository) Save(p *models.StatusPage, logo []byte, logoType string) error {
	tx, err := DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.Exec(`UPDATE status_pages SET slug = ?, name = ?, theme = ?, timezone = ?, published = ?,
		show_uptime = ?, show_incidents = ?, show_maintenance = ?, show_response_time = ?, updated_at = ? WHERE id = ?`,
		p.Slug, p.Name, p.Theme, p.Timezone, p.Published,
		p.ShowUptime, p.ShowIncidents, p.ShowMaintenance, p.ShowResponseTime, time.Now(), p.ID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	if logo != nil {
		var stored any // NULL when cleared
		if len(logo) > 0 {
			stored = logo
		}
		if _, err := tx.Exec(`UPDATE status_pages SET logo = ?, logo_type = ? WHERE id = ?`, stored, logoType, p.ID); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`DELETE FROM status_page_entries WHERE page_id = ?`, p.ID); err != nil {
		return err
	}
	for i, e := range p.Entries {
		var serviceID any // NULL for a section title
		if e.ServiceID != "" {
			serviceID = e.ServiceID
		}
		if _, err := tx.Exec(`INSERT INTO status_page_entries (page_id, position, service_id, name) VALUES (?, ?, ?, ?)`,
			p.ID, i, serviceID, e.Name); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// Logo returns a published page's image and content type, or sql.ErrNoRows when there is none.
func (r *StatusPageRepository) Logo(slug string) ([]byte, string, error) {
	return r.logo(`slug = ? AND published = 1`, slug)
}

// LogoByID is Logo for the editor, published or not.
func (r *StatusPageRepository) LogoByID(id int64) ([]byte, string, error) {
	return r.logo(`id = ?`, id)
}

func (r *StatusPageRepository) logo(where string, arg any) ([]byte, string, error) {
	var data []byte
	var contentType string
	err := DB.QueryRow(`SELECT logo, logo_type FROM status_pages WHERE `+where+` AND logo IS NOT NULL`, arg).Scan(&data, &contentType)
	return data, contentType, err
}

// Delete removes a page and its rows.
func (r *StatusPageRepository) Delete(id int64) error {
	res, err := DB.Exec(`DELETE FROM status_pages WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	return nil
}
