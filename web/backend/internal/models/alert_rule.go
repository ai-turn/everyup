package models

import "time"

// AlertRuleType discriminates resource vs service rules
type AlertRuleType string

const (
	AlertRuleTypeResource AlertRuleType = "resource"
	AlertRuleTypeService  AlertRuleType = "service"
	AlertRuleTypeLog      AlertRuleType = "log"
	AlertRuleTypeSystem   AlertRuleType = "system"
	// AlertRuleTypeRequest rules judge a window of API requests (error rate,
	// latency percentiles) on a timer, not one event at a time.
	AlertRuleTypeRequest AlertRuleType = "request"
)

// MaxAlertCooldown is the longest cooldown a rule may set: one day, in seconds.
const MaxAlertCooldown = 86400

// UsesCooldown reports whether the rule's evaluator reads Cooldown. Resource and request rules
// re-check on a timer and need it to stay quiet; ingest-time rules (uptime, log, metric) dedup per
// series instead and store 0.
func (t AlertRuleType) UsesCooldown() bool {
	return t == AlertRuleTypeResource || t == AlertRuleTypeRequest
}

// CooldownError explains why cooldown is out of range for the rule type, or returns "".
// 0 is not "no cooldown": the resource and request evaluators would re-alert on every check.
func CooldownError(t AlertRuleType, cooldown int) string {
	if cooldown > MaxAlertCooldown {
		return "cooldown must be at most 86400 seconds"
	}
	if t.UsesCooldown() && cooldown < 1 {
		return "cooldown must be between 1 and 86400 seconds"
	}
	if cooldown < 0 {
		return "cooldown must not be negative"
	}
	return ""
}

// AlertMetric is the metric being evaluated
type AlertMetric string

const (
	AlertMetricCPU          AlertMetric = "cpu"
	AlertMetricMemory       AlertMetric = "memory"
	AlertMetricDisk         AlertMetric = "disk"
	AlertMetricDiskForecast AlertMetric = "disk_forecast" // hours until a disk is full at the rate it has grown lately
	AlertMetricStatusChange AlertMetric = "status_change"
	AlertMetricHTTPStatus   AlertMetric = "http_status"   // "체크 실패": follows the check's verdict and, like the outage metrics below, ignores Operator and Threshold
	AlertMetricResponseTime AlertMetric = "response_time" // Response time in ms
	AlertMetricLogLevel     AlertMetric = "log_level"
	AlertMetricApiStatus    AlertMetric = "api_status_code" // captured API request status code
	AlertMetricOtelMetric   AlertMetric = "otel_metric"     // OTLP metric value; pairs with MetricName
	AlertMetricErrorRate    AlertMetric = "error_rate"      // % of API requests failing over the last Duration minutes
	AlertMetricLatencyP95   AlertMetric = "latency_p95"     // API request p95 in ms over the last Duration minutes
	AlertMetricLatencyP99   AlertMetric = "latency_p99"     // API request p99 in ms over the last Duration minutes
	AlertMetricCertDaysLeft AlertMetric = "cert_days_left"  // whole days until an HTTPS monitor's certificate expires
	// The outage metrics are yes or no, so their rules ignore Operator and Threshold.
	AlertMetricNoReport      AlertMetric = "no_report"      // resource rule: a server's Collector sent nothing for Duration minutes
	AlertMetricContainerDown AlertMetric = "container_down" // service rule: a container that was up is down; never judges monitors
	// AlertMetricDBAttention is as much a yes or no: a database has had a DBStatus.Attention for Duration minutes.
	// AgentID is the server whose databases a resource rule of it watches, ServiceID the one database.
	AlertMetricDBAttention AlertMetric = "db_attention"
)

// IsUptime reports whether the metric is judged per uptime check (service_id = monitor).
func (m AlertMetric) IsUptime() bool {
	return m == AlertMetricHTTPStatus || m == AlertMetricResponseTime || m == AlertMetricCertDaysLeft
}

// MinNoReportMinutes is the shortest silence a no_report rule may alert on. The screens call a server
// stale after the same 2 minutes; Collectors report every 30 to 60 seconds.
const MinNoReportMinutes = 2

// OutageRuleError explains why an outage metric does not fit the rule, or returns "".
func OutageRuleError(t AlertRuleType, metric AlertMetric, duration int) string {
	switch {
	case metric == AlertMetricNoReport && t != AlertRuleTypeResource:
		return "no_report requires the resource rule type"
	case metric == AlertMetricNoReport && duration < MinNoReportMinutes:
		return "no_report rules need a duration of at least 2 minutes"
	case metric == AlertMetricContainerDown && t != AlertRuleTypeService:
		return "container_down requires the service rule type"
	case metric == AlertMetricDBAttention && t != AlertRuleTypeResource:
		return "db_attention requires the resource rule type"
	}
	return ""
}

// MaxForecastHours is the longest time ahead a disk_forecast rule may look: 6 hours of history say
// little about what comes after a week.
const MaxForecastHours = 168

// DiskForecastError explains why a disk_forecast rule cannot be judged, or returns "". Its value has no
// upper end (a disk that does not grow), so only "at most" makes sense.
func DiskForecastError(t AlertRuleType, metric AlertMetric, operator AlertOperator, threshold float64) string {
	switch {
	case metric != AlertMetricDiskForecast:
		return ""
	case t != AlertRuleTypeResource:
		return "disk_forecast requires the resource rule type"
	case operator != AlertOperatorLTE && operator != AlertOperatorLT:
		return "disk_forecast rules need the operator lte or lt"
	case threshold < 1 || threshold > MaxForecastHours:
		return "disk_forecast rules need a threshold between 1 and 168 hours"
	}
	return ""
}

// AlertOperator defines comparison operators
type AlertOperator string

const (
	AlertOperatorGT  AlertOperator = "gt"
	AlertOperatorLT  AlertOperator = "lt"
	AlertOperatorGTE AlertOperator = "gte"
	AlertOperatorLTE AlertOperator = "lte"
	AlertOperatorEQ  AlertOperator = "eq"
)

// Valid reports whether the evaluators know the operator.
func (o AlertOperator) Valid() bool {
	switch o {
	case AlertOperatorGT, AlertOperatorLT, AlertOperatorGTE, AlertOperatorLTE, AlertOperatorEQ:
		return true
	}
	return false
}

// AlertSeverity defines alert severity levels
type AlertSeverity string

const (
	AlertSeverityCritical AlertSeverity = "critical"
	AlertSeverityWarning  AlertSeverity = "warning"
	AlertSeverityInfo     AlertSeverity = "info"
)

// AlertRule represents a threshold-based alerting rule
type AlertRule struct {
	ID         string        `json:"id"`
	Name       string        `json:"name"`
	Type       AlertRuleType `json:"type"`
	AgentID    *string       `json:"agentId"`
	ServiceKey *string       `json:"serviceKey"`
	ServiceID  *string       `json:"serviceId"`
	Metric     AlertMetric   `json:"metric"`
	MetricName string        `json:"metricName,omitempty"` // OTLP metric name when Metric == otel_metric
	MetricUnit string        `json:"metricUnit,omitempty"` // Display metadata from the metric catalog
	Operator   AlertOperator `json:"operator"`
	Threshold  float64       `json:"threshold"`
	Duration   int           `json:"duration"` // minutes the breach lasts (resource), window minutes (request), consecutive checks (uptime)
	Severity   AlertSeverity `json:"severity"`
	IsEnabled  bool          `json:"isEnabled"`
	IsSystem   bool          `json:"isSystem"` // system rules cannot be deleted
	Cooldown   int           `json:"cooldown"` // seconds between re-alerts
	Message    string        `json:"message"`  // optional custom alert message
	// Repeat alerts (service and database rules only): resend an unacknowledged alert every RepeatInterval
	// seconds (0 = off), at most RepeatMax times (0 = until recovery).
	RepeatInterval int       `json:"repeatInterval"`
	RepeatMax      int       `json:"repeatMax"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`

	// Populated by JOIN queries, not stored in alert_rules table
	ChannelIDs      []string   `json:"channelIds,omitempty"`
	LastTriggeredAt *time.Time `json:"lastTriggeredAt,omitempty"`
	// FiringSince is when the rule's oldest alert that has not recovered went out; nil when it is not
	// firing (see loadFiringSinceAll). Rules that alert on single events never set it.
	FiringSince *time.Time `json:"firingSince,omitempty"`
}

// AlertRuleCreateRequest is the API request to create a rule
type AlertRuleCreateRequest struct {
	Name           string        `json:"name"`
	Type           AlertRuleType `json:"type"`
	AgentID        *string       `json:"agentId"`
	ServiceKey     *string       `json:"serviceKey"`
	ServiceID      *string       `json:"serviceId"`
	Metric         AlertMetric   `json:"metric"`
	MetricName     string        `json:"metricName"`
	MetricUnit     string        `json:"metricUnit"`
	Operator       AlertOperator `json:"operator"`
	Threshold      float64       `json:"threshold"`
	Duration       int           `json:"duration"`
	Severity       AlertSeverity `json:"severity"`
	IsEnabled      *bool         `json:"isEnabled"`
	Cooldown       int           `json:"cooldown"`
	Message        string        `json:"message"`
	ChannelIDs     []string      `json:"channelIds"`
	RepeatInterval int           `json:"repeatInterval"`
	RepeatMax      *int          `json:"repeatMax"`
}

// ToAlertRule converts request into model with defaults applied
func (r *AlertRuleCreateRequest) ToAlertRule(id string) *AlertRule {
	isEnabled := true
	if r.IsEnabled != nil {
		isEnabled = *r.IsEnabled
	}
	if r.Operator == "" {
		r.Operator = AlertOperatorGT
		if r.Metric == AlertMetricDiskForecast {
			r.Operator = AlertOperatorLTE
		}
	}
	if r.Duration <= 0 {
		r.Duration = 1
	}
	if r.Severity == "" {
		r.Severity = AlertSeverityWarning
	}
	if r.Cooldown <= 0 {
		r.Cooldown = 300
	}
	repeatMax := DefaultRepeatMax
	if r.RepeatMax != nil {
		repeatMax = *r.RepeatMax
	}
	now := time.Now()
	return &AlertRule{
		RepeatInterval: r.RepeatInterval,
		RepeatMax:      repeatMax,
		ID:             id,
		Name:           r.Name,
		Type:           r.Type,
		AgentID:        r.AgentID,
		ServiceKey:     r.ServiceKey,
		ServiceID:      r.ServiceID,
		Metric:         r.Metric,
		MetricName:     r.MetricName,
		MetricUnit:     r.MetricUnit,
		Operator:       r.Operator,
		Threshold:      r.Threshold,
		Duration:       r.Duration,
		Severity:       r.Severity,
		IsEnabled:      isEnabled,
		Cooldown:       r.Cooldown,
		Message:        r.Message,
		ChannelIDs:     r.ChannelIDs,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
}

// AlertRuleUpdateRequest is the API request to update a rule (partial)
type AlertRuleUpdateRequest struct {
	Name           *string        `json:"name"`
	AgentID        *string        `json:"agentId"`
	ServiceKey     *string        `json:"serviceKey"`
	ServiceID      *string        `json:"serviceId"`
	Metric         *AlertMetric   `json:"metric"`
	MetricName     *string        `json:"metricName"`
	MetricUnit     *string        `json:"metricUnit"`
	Operator       *AlertOperator `json:"operator"`
	Threshold      *float64       `json:"threshold"`
	Duration       *int           `json:"duration"`
	Severity       *AlertSeverity `json:"severity"`
	IsEnabled      *bool          `json:"isEnabled"`
	Cooldown       *int           `json:"cooldown"`
	Message        *string        `json:"message"`
	ChannelIDs     *[]string      `json:"channelIds"`
	RepeatInterval *int           `json:"repeatInterval"`
	RepeatMax      *int           `json:"repeatMax"`
}

// DefaultRepeatMax is the repeat count a new rule gets (the form shows it even while repeat is off).
const DefaultRepeatMax = 6

// RepeatError explains why repeat settings are out of range for the rule type, or returns "".
// Only service and database rules repeat: the other resource and request rules already re-alert every cooldown,
// and log and metric rules dedup per series with no recovery to stop at.
func RepeatError(t AlertRuleType, metric AlertMetric, interval, maxCount int) string {
	if interval != 0 && t != AlertRuleTypeService && metric != AlertMetricDBAttention {
		return "repeat alerts are only available for uptime and database rules"
	}
	if interval != 0 && (interval < 60 || interval > MaxAlertCooldown) {
		return "repeatInterval must be 0 or between 60 and 86400 seconds"
	}
	if maxCount < 0 || maxCount > 100 {
		return "repeatMax must be between 0 and 100"
	}
	return ""
}
