package models

import (
	"time"

	"github.com/aiturn/everyup/internal/dbstatus"
)

// DBInstance is a database that is watched: one address to connect to, on or reached from its server.
type DBInstance struct {
	ID       string `json:"id"`
	ServerID string `json:"serverId"`
	Kind     string `json:"kind"`
	Name     string `json:"name"`
	// Address is where the server's collector connects to; "" is the server itself.
	Address string `json:"address,omitempty"`
	// Container is the key of the container it runs in, when it was added from one.
	Container string `json:"container,omitempty"`
	// OS is the system of the server that asks the database, windows or linux, for the command to show. "": not known.
	OS        string    `json:"os,omitempty"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// The connection states of a database.
const (
	DBWaiting    = "waiting" // nothing arrived yet
	DBCollecting = "collecting"
	DBStopped    = "stopped"
)

// The reasons to look at a database.
const (
	DBTooManyConnections = "connections"        // value of limit
	DBBlockedQueries     = "blocked"            // value: seconds, count: waiting sessions
	DBReplicationLag     = "replicationLag"     // value: seconds
	DBReplicationStopped = "replicationStopped" //
	DBUnreachable        = "unreachable"        // the collector sends the server's other values, but none of the database
	DBCollectorSilent    = "collectorSilent"    // the collector sends nothing at all
)

// DBAttention is one reason to look at a database.
type DBAttention struct {
	Reason string     `json:"reason"`
	Value  float64    `json:"value,omitempty"`
	Limit  float64    `json:"limit,omitempty"`
	Count  int        `json:"count,omitempty"`
	Since  *time.Time `json:"since,omitempty"`
	// Problem is why an unreachable database in a container cannot be read, as its Docker Collector says.
	Problem string `json:"problem,omitempty"`
	// Blocker is the user of the session that blocks the longest wait, for the alert.
	Blocker string `json:"-"`
}

// The problems a Docker Collector reports (agent/internal/databases). It never sends the database's own words.
var DBProblems = []string{"password", "unreachable", "permission", "stopped", "network", "networkDenied", "other"}

// Why a value is missing.
const (
	DBNotProvided          = "notProvided"          // the kind has no such value
	DBNoReplication        = "noReplication"        // no replica is connected, or it is not one
	DBPerformanceSchemaOff = "performanceSchemaOff" // MySQL and MariaDB: performance_schema=ON and a restart
	DBPgStatStatementsOff  = "pgStatStatementsOff"  // PostgreSQL: the extension, and a restart when it is not preloaded
	DBNotReceived          = "notReceived"          // it should be there: a missing permission, or too early
)

// DBMissing says why a value of the screen is not there. Value is the name in dbstatus.Trend, or "queries"
// or "blocks" for those lists.
type DBMissing struct {
	Value  string `json:"value"`
	Reason string `json:"reason"`
}

// DBStatus is a database with what is known about it now.
type DBStatus struct {
	DBInstance
	Status     string          `json:"status"`
	LastSeenAt *time.Time      `json:"lastSeenAt,omitempty"`
	Version    string          `json:"version,omitempty"`
	Now        *dbstatus.Trend `json:"now,omitempty"` // only while it is collected
	// SizeGrowth is over the last 7 days, or since the first size when that is later.
	SizeGrowth *DBSizeGrowth `json:"sizeGrowth,omitempty"`
	Attention  []DBAttention `json:"attention"`
	Missing    []DBMissing   `json:"missing"`
}

// DBSizeGrowth is how much larger a database is than it was. Negative: smaller.
type DBSizeGrowth struct {
	Bytes float64   `json:"bytes"`
	Since time.Time `json:"since"`
}

// DBQuery is a query, or a command of a database without queries, over a time.
type DBQuery struct {
	ID             int64    `json:"id"` // 0: all the queries that were not kept one by one
	Database       string   `json:"database,omitempty"`
	Text           string   `json:"text"`
	Calls          int64    `json:"calls"`
	CallsPerSecond float64  `json:"callsPerSecond"`
	TotalMs        float64  `json:"totalMs"`
	AvgMs          float64  `json:"avgMs"`
	SharePercent   float64  `json:"sharePercent"` // of the time of all queries
	RowsExamined   *float64 `json:"rowsExaminedPerCall,omitempty"`
	RowsReturned   *float64 `json:"rowsReturnedPerCall,omitempty"`
	BytesRead      *float64 `json:"bytesReadPerCall,omitempty"` // from memory or disk
	// FirstSeenAt is not there for a query that ran already when the statistics began.
	FirstSeenAt *time.Time     `json:"firstSeenAt,omitempty"`
	Trend       []DBQueryPoint `json:"trend"`
}

// DBQueryPoint is one step of a query's trend. A step in which it did not run is not there.
type DBQueryPoint struct {
	At             time.Time `json:"at"`
	Calls          int64     `json:"calls"`
	CallsPerSecond float64   `json:"callsPerSecond"`
	TotalMs        float64   `json:"totalMs"`
	AvgMs          float64   `json:"avgMs"`
}

// DBQueryList is the queries of a time.
type DBQueryList struct {
	StepSeconds int       `json:"stepSeconds"`
	Queries     []DBQuery `json:"queries"`
	Total       int       `json:"total"` // before the limit
	// Other is what ran beyond the number of queries that is kept one by one.
	Other *DBQuery `json:"other,omitempty"`
}

// DBBlock is one blocker over the time it was seen.
type DBBlock struct {
	ID        int64     `json:"id"`
	StartedAt time.Time `json:"startedAt"` // of the first wait
	LastAt    time.Time `json:"lastAt"`
	Active    bool      `json:"active"`
	dbstatus.Block
}

// FoundDB is a database that a server's versions or containers show and that is not watched yet.
type FoundDB struct {
	Kind      string `json:"kind"`
	Name      string `json:"name"` // of the container, or of the kind
	Version   string `json:"version,omitempty"`
	Container string `json:"container,omitempty"` // key; "": installed on the server itself
}
