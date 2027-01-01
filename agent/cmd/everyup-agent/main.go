package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	// Embed the timezone database so the TZ env var works in the alpine/scratch
	// image (no OS tzdata): without it agent log lines stay UTC while app logs
	// and the web UI render in local time, which reads as a 9-hour clock skew.
	_ "time/tzdata"

	"github.com/aiturn/everyup/agent/internal/agent"
	"github.com/aiturn/everyup/agent/internal/config"
	"github.com/aiturn/everyup/agent/internal/databases"
	"github.com/aiturn/everyup/agent/internal/telemetrygateway"
)

// stopGrace is how long the Collector keeps working after a stop signal. On a reboot Docker stops every
// container at once, and OpenTelemetry SDKs send their spans every 5 seconds: a gateway that closes at
// once loses the last batch of each app. Docker kills the container 10 seconds after the signal.
const stopGrace = 6 * time.Second

// stopAfter returns a context that ends grace after the first signal. A second signal ends the process.
func stopAfter(signals chan os.Signal, grace time.Duration) context.Context {
	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		<-signals
		signal.Stop(signals)
		time.Sleep(grace)
		cancel()
	}()
	return ctx
}

func main() {
	cfg, err := config.LoadFromEnv()
	if err != nil {
		log.Fatalf("failed to load config: %v", err)
	}
	if len(os.Args) > 1 && os.Args[1] == "database" {
		os.Exit(databases.Command(cfg.DataDir, os.Args[2:], os.Stdin, os.Stdout))
	}
	if len(os.Args) > 1 {
		if len(os.Args) != 3 || os.Args[1] != "gateway-token" {
			log.Fatal("usage: everyup-agent gateway-token <service-name>")
		}
		token, err := telemetrygateway.MintServiceToken(cfg.AgentAPIKey, os.Args[2])
		if err != nil {
			log.Fatal(err)
		}
		_, _ = os.Stdout.WriteString(token + "\n")
		return
	}

	signals := make(chan os.Signal, 1)
	signal.Notify(signals, os.Interrupt, syscall.SIGTERM)
	grace := time.Duration(0)
	if cfg.TelemetryGatewayEnabled {
		grace = stopGrace
	}
	ctx := stopAfter(signals, grace)

	app, err := agent.New(cfg)
	if err != nil {
		log.Fatalf("failed to create agent: %v", err)
	}
	if err := app.Run(ctx); err != nil {
		log.Fatalf("agent stopped with error: %v", err)
	}
}
