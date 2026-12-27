package models

import "time"

// TelemetrySignal is one OTLP signal a direct connection may ingest.
type TelemetrySignal string

const (
	TelemetrySignalLogs    TelemetrySignal = "logs"
	TelemetrySignalMetrics TelemetrySignal = "metrics"
	TelemetrySignalTraces  TelemetrySignal = "traces"
)

// AppSetup is how an app was connected, where the screens and key handling differ by it.
type AppSetup string

// AppSetupServerLogs is an app whose logs a Collector on the server reads: it is connected with an
// install command and has no environment variables.
const AppSetupServerLogs AppSetup = "server-logs"

// AppSetupAuto is an app whose requests and journal are collected from outside, on a Linux server without
// Docker. Like AppSetupServerLogs, a Collector on the server sends them with an install command's key.
const AppSetupAuto AppSetup = "auto"

// The languages: these apps can be connected with one command where they run as a service.
const (
	AppSetupNode   AppSetup = "node"
	AppSetupPython AppSetup = "python"
	AppSetupJava   AppSetup = "java"
	AppSetupDotnet AppSetup = "dotnet"
	AppSetupGo     AppSetup = "go"
)

// ObservedService is an application or workload that can receive telemetry
// without an Agent. Agent-discovered services continue to use AgentService
// until their identity migration is completed.
type ObservedService struct {
	ID              string            `json:"id"`
	Name            string            `json:"name"`
	ServerID        string            `json:"serverId,omitempty"`
	Signals         []TelemetrySignal `json:"signals"`
	LogLevelFilter  []LogLevel        `json:"logLevelFilter,omitempty"`
	ApiExcludePaths []string          `json:"apiExcludePaths,omitempty"`
	Setup           AppSetup          `json:"setup,omitempty"`
	IsActive        bool              `json:"isActive"`
	ApiKeyMasked    string            `json:"apiKeyMasked,omitempty"`
	LastSeenAt      *time.Time        `json:"lastSeenAt,omitempty"`
	CreatedAt       time.Time         `json:"createdAt"`
	UpdatedAt       time.Time         `json:"updatedAt"`
}

// ObservedServiceInput is the management input for a direct Observed Service.
type ObservedServiceInput struct {
	Name     string            `json:"name"`
	ServerID string            `json:"serverId,omitempty"`
	Signals  []TelemetrySignal `json:"signals"`
	Setup    AppSetup          `json:"setup,omitempty"` // create only
}

// ObservedServiceSetup includes the one-time plaintext credential returned by
// create and rotate operations.
type ObservedServiceSetup struct {
	ObservedService
	ApiKey string `json:"apiKey"`
}
