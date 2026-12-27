package database

import (
	"database/sql"
	"encoding/json"
	"log"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/crypto"
	"github.com/aiturn/everyup/internal/models"
)

// ServiceRepository handles service data operations
type ServiceRepository struct{}

// NewServiceRepository creates a new service repository
func NewServiceRepository() *ServiceRepository {
	return &ServiceRepository{}
}

// unmarshalLogLevelFilter parses a nullable JSON string into []models.LogLevel.
// Returns nil if the column is NULL or empty (= accept all levels).
func unmarshalLogLevelFilter(col sql.NullString) []models.LogLevel {
	if !col.Valid || col.String == "" || col.String == "[]" || col.String == "null" {
		return nil
	}
	var levels []models.LogLevel
	json.Unmarshal([]byte(col.String), &levels)
	return levels
}

// marshalLogLevelFilter serialises []models.LogLevel to a JSON string for storage.
// nil / empty slice → NULL (accept all).
func marshalLogLevelFilter(filter []models.LogLevel) interface{} {
	if len(filter) == 0 {
		return nil
	}
	b, _ := json.Marshal(filter)
	return string(b)
}

// unmarshalStringList parses a nullable JSON array column into []string.
// Returns nil for NULL / empty / "[]" — caller can treat nil as empty list.
func unmarshalStringList(col sql.NullString) []string {
	if !col.Valid || col.String == "" || col.String == "[]" || col.String == "null" {
		return nil
	}
	var out []string
	json.Unmarshal([]byte(col.String), &out)
	return out
}

// marshalStringList serialises []string to a JSON string for storage.
// nil → "[]" so the column has a stable shape (preserves default).
func marshalStringList(list []string) string {
	if len(list) == 0 {
		return "[]"
	}
	b, _ := json.Marshal(list)
	return string(b)
}

// serviceServerColumn reads the group from the owning server, then the server id.
const serviceServerColumn = `COALESCE(server_id, '')`

// GetAll returns all services, optionally filtered by type.
// Example: GetAll("http", "tcp") returns only http and tcp services.
// Call with no arguments to return all services.
func (r *ServiceRepository) GetAll(typeFilter ...string) ([]models.Service, error) {
	query := `SELECT id, name, ` + serviceServerColumn + `, type, is_active, url, port, method, headers, body,
		       expected_status, interval, timeout, tags, schedule_type, cron_expression,
		       api_key_masked, log_level_filter, api_exclude_paths, ` + keywordColumns + `, push_token, grace_period, last_push_at, created_at, updated_at
		FROM services`

	var args []interface{}
	if len(typeFilter) > 0 {
		placeholders := make([]string, len(typeFilter))
		for i, t := range typeFilter {
			placeholders[i] = "?"
			args = append(args, t)
		}
		query += " WHERE type IN (" + strings.Join(placeholders, ",") + ")"
	}
	query += " ORDER BY name"

	rows, err := DB.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var services []models.Service
	for rows.Next() {
		var s models.Service
		var isActive int
		var url, method, headers, body, tags, scheduleType, cronExpression sql.NullString
		var port, expectedStatus, interval, timeout sql.NullInt64
		var apiKeyMasked, logLevelFilter, apiExcludePaths sql.NullString
		var push pushColumns
		if err := rows.Scan(&s.ID, &s.Name, &s.ServerID, &s.Type, &isActive, &url, &port, &method, &headers, &body,
			&expectedStatus, &interval, &timeout, &tags, &scheduleType, &cronExpression,
			&apiKeyMasked, &logLevelFilter, &apiExcludePaths, &s.Keyword, &s.KeywordMode, &s.KeywordCaseSensitive,
			&push.token, &push.grace, &push.last, &s.CreatedAt, &s.UpdatedAt); err != nil {
			return nil, err
		}
		push.apply(&s)
		s.IsActive = isActive == 1
		if url.Valid {
			s.URL = url.String
		}
		if port.Valid {
			s.Port = int(port.Int64)
		}
		if method.Valid {
			s.Method = method.String
		}
		s.Headers = decodeHeaders(headers)
		if body.Valid {
			s.Body = body.String
		}
		if expectedStatus.Valid {
			s.ExpectedStatus = int(expectedStatus.Int64)
		}
		if interval.Valid {
			s.Interval = int(interval.Int64)
		}
		if timeout.Valid {
			s.Timeout = int(timeout.Int64)
		}
		if tags.Valid && tags.String != "" {
			json.Unmarshal([]byte(tags.String), &s.Tags)
		}
		if scheduleType.Valid {
			s.ScheduleType = models.ScheduleType(scheduleType.String)
		} else {
			s.ScheduleType = models.ScheduleTypeInterval
		}
		if cronExpression.Valid {
			s.CronExpression = cronExpression.String
		}
		if apiKeyMasked.Valid {
			s.ApiKeyMasked = apiKeyMasked.String
		}
		s.LogLevelFilter = unmarshalLogLevelFilter(logLevelFilter)
		s.ApiExcludePaths = unmarshalStringList(apiExcludePaths)
		s.Status = models.StatusUnknown
		services = append(services, s)
	}
	return services, rows.Err()
}

// GetByID returns a service by ID
func (r *ServiceRepository) GetByID(id string) (*models.Service, error) {
	var s models.Service
	var isActive int
	var url, method, headers, body, tags, scheduleType, cronExpression sql.NullString
	var port, expectedStatus, interval, timeout sql.NullInt64
	var apiKeyHash, apiKeyMasked, logLevelFilter, apiExcludePaths sql.NullString
	var certExpiresAt sql.NullTime
	var push pushColumns

	err := DB.QueryRow(`
		SELECT id, name, `+serviceServerColumn+`, type, is_active, url, port, method, headers, body,
		       expected_status, interval, timeout, tags, schedule_type, cron_expression,
		       api_key, api_key_masked, log_level_filter, api_exclude_paths, cert_expires_at,
		       `+keywordColumns+`, push_token, grace_period, last_push_at, created_at, updated_at
		FROM services WHERE id = ?
	`, id).Scan(&s.ID, &s.Name, &s.ServerID, &s.Type, &isActive, &url, &port, &method, &headers, &body,
		&expectedStatus, &interval, &timeout, &tags, &scheduleType, &cronExpression,
		&apiKeyHash, &apiKeyMasked, &logLevelFilter, &apiExcludePaths, &certExpiresAt,
		&s.Keyword, &s.KeywordMode, &s.KeywordCaseSensitive, &push.token, &push.grace, &push.last, &s.CreatedAt, &s.UpdatedAt)

	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	s.IsActive = isActive == 1
	if url.Valid {
		s.URL = url.String
	}
	if port.Valid {
		s.Port = int(port.Int64)
	}
	if method.Valid {
		s.Method = method.String
	}
	s.Headers = decodeHeaders(headers)
	if body.Valid {
		s.Body = body.String
	}
	if expectedStatus.Valid {
		s.ExpectedStatus = int(expectedStatus.Int64)
	}
	if interval.Valid {
		s.Interval = int(interval.Int64)
	}
	if timeout.Valid {
		s.Timeout = int(timeout.Int64)
	}
	if tags.Valid && tags.String != "" {
		json.Unmarshal([]byte(tags.String), &s.Tags)
	}
	if scheduleType.Valid {
		s.ScheduleType = models.ScheduleType(scheduleType.String)
	} else {
		s.ScheduleType = models.ScheduleTypeInterval
	}
	if cronExpression.Valid {
		s.CronExpression = cronExpression.String
	}
	if apiKeyHash.Valid {
		s.ApiKey = apiKeyHash.String // hash — used internally for cache invalidation
	}
	if apiKeyMasked.Valid {
		s.ApiKeyMasked = apiKeyMasked.String
	}
	s.LogLevelFilter = unmarshalLogLevelFilter(logLevelFilter)
	s.ApiExcludePaths = unmarshalStringList(apiExcludePaths)
	if certExpiresAt.Valid {
		s.CertExpiresAt = &certExpiresAt.Time
	}
	push.apply(&s)
	s.Status = models.StatusUnknown

	return &s, nil
}

// SetCertExpiry records the TLS certificate expiry the checker saw.
func (r *ServiceRepository) SetCertExpiry(id string, expiresAt time.Time) error {
	_, err := DB.Exec(`UPDATE services SET cert_expires_at = ? WHERE id = ?`, expiresAt.UTC(), id)
	return err
}

// encodeHeaders stores request headers encrypted: they often carry an API token.
func encodeHeaders(headers map[string]string) ([]byte, error) {
	if len(headers) == 0 {
		return nil, nil
	}
	plain, err := json.Marshal(headers)
	if err != nil {
		return nil, err
	}
	enc, err := crypto.Encrypt(string(plain))
	return []byte(enc), err
}

// decodeHeaders reads encrypted headers and the plain JSON stored before encryption.
func decodeHeaders(stored sql.NullString) map[string]string {
	if !stored.Valid || stored.String == "" {
		return nil
	}
	plain, err := crypto.Decrypt(stored.String)
	if err != nil {
		log.Printf("[ServiceRepository] cannot decrypt monitor headers: %v", err)
		return nil
	}
	var headers map[string]string
	_ = json.Unmarshal([]byte(plain), &headers)
	return headers
}

// keywordColumns reads the HTTP keyword check (migrateV64); NULL-safe for rows written before it.
const keywordColumns = `COALESCE(keyword, ''), COALESCE(keyword_mode, ''), COALESCE(keyword_case_sensitive, 0)`

// migrateV55 adds the TLS certificate expiry an HTTPS uptime check observed.
func migrateV55() error {
	if _, err := DB.Exec(`ALTER TABLE services ADD COLUMN cert_expires_at DATETIME`); err != nil && !isDuplicateColumnError(err) {
		return err
	}
	return nil
}

// Create creates a new service
func (r *ServiceRepository) Create(s *models.Service) error {
	var headersJSON, tagsJSON []byte
	var err error

	if headersJSON, err = encodeHeaders(s.Headers); err != nil {
		return err
	}
	if s.Tags != nil {
		tagsJSON, err = json.Marshal(s.Tags)
		if err != nil {
			return err
		}
	}

	isActive := 0
	if s.IsActive {
		isActive = 1
	}

	// Default to "interval" if not set
	scheduleType := string(s.ScheduleType)
	if scheduleType == "" {
		scheduleType = string(models.ScheduleTypeInterval)
	}

	// Callers that bypass the API (config-file monitors) still need a server.
	if s.ServerID == "" && s.Type.IsUptimeMonitor() {
		if s.ServerID, err = NewServerRepository().ResolveForTarget(ServerTargetMonitor, "", s.Name); err != nil {
			return err
		}
	}

	_, err = DB.Exec(`
		INSERT INTO services (id, name, server_id, type, is_active, url, port, method, headers, body,
		                      expected_status, interval, timeout, tags, schedule_type, cron_expression,
		                      api_key, api_key_masked, log_level_filter, api_exclude_paths,
		                      keyword, keyword_mode, keyword_case_sensitive, push_token, grace_period, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, s.ID, s.Name, nullableID(s.ServerID), s.Type, isActive, s.URL, s.Port, s.Method, string(headersJSON), s.Body,
		s.ExpectedStatus, s.Interval, s.Timeout, string(tagsJSON), scheduleType, s.CronExpression,
		crypto.HashApiKey(s.ApiKey), s.ApiKeyMasked, marshalLogLevelFilter(s.LogLevelFilter),
		marshalStringList(s.ApiExcludePaths), s.Keyword, s.KeywordMode, s.KeywordCaseSensitive,
		nullableID(s.PushToken), s.GracePeriod, s.CreatedAt, s.UpdatedAt)
	return err
}

// Update updates a service
func (r *ServiceRepository) Update(s *models.Service) error {
	var headersJSON, tagsJSON []byte
	var err error

	if headersJSON, err = encodeHeaders(s.Headers); err != nil {
		return err
	}
	if s.Tags != nil {
		tagsJSON, err = json.Marshal(s.Tags)
		if err != nil {
			return err
		}
	}

	isActive := 0
	if s.IsActive {
		isActive = 1
	}

	// Default to "interval" if not set
	scheduleType := string(s.ScheduleType)
	if scheduleType == "" {
		scheduleType = string(models.ScheduleTypeInterval)
	}

	s.UpdatedAt = time.Now()
	_, err = DB.Exec(`
		UPDATE services SET name = ?, type = ?, is_active = ?, url = ?, port = ?, method = ?,
		                    headers = ?, body = ?, expected_status = ?, interval = ?, timeout = ?,
		                    tags = ?, schedule_type = ?, cron_expression = ?,
		                    log_level_filter = ?, api_exclude_paths = ?, grace_period = ?, updated_at = ?,
		                    keyword = ?, keyword_mode = ?, keyword_case_sensitive = ?,
		                    -- RHS sees the old url: a certificate seen at another address no longer applies.
		                    cert_expires_at = CASE WHEN url = ? THEN cert_expires_at ELSE NULL END
		WHERE id = ?
	`, s.Name, s.Type, isActive, s.URL, s.Port, s.Method, string(headersJSON), s.Body,
		s.ExpectedStatus, s.Interval, s.Timeout, string(tagsJSON), scheduleType, s.CronExpression,
		marshalLogLevelFilter(s.LogLevelFilter), marshalStringList(s.ApiExcludePaths), s.GracePeriod, s.UpdatedAt,
		s.Keyword, s.KeywordMode, s.KeywordCaseSensitive, s.URL, s.ID)
	return err
}

// Delete removes a configured monitor and its persisted check history through
// the services foreign-key relationship.
func (r *ServiceRepository) Delete(id string) error {
	result, err := DB.Exec(`DELETE FROM services WHERE id = ?`, id)
	if err != nil {
		return err
	}
	rows, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if rows == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// GetActive returns all active services (is_active = 1)
func (r *ServiceRepository) GetActive() ([]models.Service, error) {
	rows, err := DB.Query(`
		SELECT id, name, type, is_active, url, port, method, headers, body,
		       expected_status, interval, timeout, tags, schedule_type, cron_expression,
		       created_at, updated_at
		FROM services
		WHERE is_active = 1
		ORDER BY name
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var services []models.Service
	for rows.Next() {
		var s models.Service
		var isActive int
		var url, method, headers, body, tags, scheduleType, cronExpression sql.NullString
		var port, expectedStatus, interval, timeout sql.NullInt64
		if err := rows.Scan(&s.ID, &s.Name, &s.Type, &isActive, &url, &port, &method, &headers, &body,
			&expectedStatus, &interval, &timeout, &tags, &scheduleType, &cronExpression,
			&s.CreatedAt, &s.UpdatedAt); err != nil {
			return nil, err
		}
		s.IsActive = isActive == 1
		if url.Valid {
			s.URL = url.String
		}
		if port.Valid {
			s.Port = int(port.Int64)
		}
		if method.Valid {
			s.Method = method.String
		}
		s.Headers = decodeHeaders(headers)
		if body.Valid {
			s.Body = body.String
		}
		if expectedStatus.Valid {
			s.ExpectedStatus = int(expectedStatus.Int64)
		}
		if interval.Valid {
			s.Interval = int(interval.Int64)
		}
		if timeout.Valid {
			s.Timeout = int(timeout.Int64)
		}
		if tags.Valid && tags.String != "" {
			json.Unmarshal([]byte(tags.String), &s.Tags)
		}
		if scheduleType.Valid {
			s.ScheduleType = models.ScheduleType(scheduleType.String)
		} else {
			s.ScheduleType = models.ScheduleTypeInterval
		}
		if cronExpression.Valid {
			s.CronExpression = cronExpression.String
		}
		s.Status = models.StatusUnknown
		services = append(services, s)
	}
	return services, nil
}

// GetByApiKeyHash returns a service by its pre-hashed API key.
// Includes log_level_filter so the ingest handler can apply per-service filtering.
func (r *ServiceRepository) GetByApiKeyHash(apiKeyHash string) (*models.Service, error) {
	if apiKeyHash == "" {
		return nil, nil
	}
	var s models.Service
	var isActive int
	var url, method, body sql.NullString
	var port, expectedStatus, interval, timeout sql.NullInt64
	var headersJSON, tagsJSON, logLevelFilter, apiExcludePaths sql.NullString

	err := DB.QueryRow(`
		SELECT id, name, type, is_active, url, port, method, headers, body,
		       expected_status, interval, timeout, tags, log_level_filter, api_exclude_paths, created_at, updated_at
		FROM services WHERE api_key = ?
	`, apiKeyHash).Scan(&s.ID, &s.Name, &s.Type, &isActive, &url, &port, &method,
		&headersJSON, &body, &expectedStatus, &interval, &timeout,
		&tagsJSON, &logLevelFilter, &apiExcludePaths, &s.CreatedAt, &s.UpdatedAt)

	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	s.IsActive = isActive == 1
	if url.Valid {
		s.URL = url.String
	}
	if port.Valid {
		s.Port = int(port.Int64)
	}
	if method.Valid {
		s.Method = method.String
	}
	if body.Valid {
		s.Body = body.String
	}
	if expectedStatus.Valid {
		s.ExpectedStatus = int(expectedStatus.Int64)
	}
	if interval.Valid {
		s.Interval = int(interval.Int64)
	}
	if timeout.Valid {
		s.Timeout = int(timeout.Int64)
	}
	if headersJSON.Valid && headersJSON.String != "" {
		json.Unmarshal([]byte(headersJSON.String), &s.Headers)
	}
	if tagsJSON.Valid && tagsJSON.String != "" {
		json.Unmarshal([]byte(tagsJSON.String), &s.Tags)
	}
	s.LogLevelFilter = unmarshalLogLevelFilter(logLevelFilter)
	s.ApiExcludePaths = unmarshalStringList(apiExcludePaths)

	return &s, nil
}

// pushColumns reads the push (heartbeat) monitor columns, NULL for other types.
type pushColumns struct {
	token sql.NullString
	grace sql.NullInt64
	last  sql.NullTime
}

func (p pushColumns) apply(s *models.Service) {
	s.PushToken = p.token.String
	s.GracePeriod = int(p.grace.Int64)
	if p.last.Valid {
		s.LastPushAt = &p.last.Time
	}
}

// GetByPushToken returns the push monitor whose signal URL carries token, or nil.
func (r *ServiceRepository) GetByPushToken(token string) (*models.Service, error) {
	if token == "" {
		return nil, nil
	}
	var id string
	err := DB.QueryRow(`SELECT id FROM services WHERE push_token = ? AND type = ?`, token, models.ServiceTypePush).Scan(&id)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return r.GetByID(id)
}

// SetLastPush records when a push monitor last received a signal.
func (r *ServiceRepository) SetLastPush(id string, at time.Time) error {
	_, err := DB.Exec(`UPDATE services SET last_push_at = ? WHERE id = ?`, at.UTC(), id)
	return err
}

// SetPushToken replaces a push monitor's token; the old signal URL stops working.
func (r *ServiceRepository) SetPushToken(id, token string) error {
	result, err := DB.Exec(`UPDATE services SET push_token = ? WHERE id = ? AND type = ?`, token, id, models.ServiceTypePush)
	if err != nil {
		return err
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// nullableID stores "" as NULL.
func nullableID(id string) interface{} {
	if id == "" {
		return nil
	}
	return id
}
