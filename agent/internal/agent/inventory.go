package agent

import (
	"context"
	"log"
	"os"
	"time"

	"github.com/aiturn/everyup/agent/internal/discovery"
	"github.com/aiturn/everyup/agent/internal/inventory"
)

// inventoryInterval keeps the versions on the screen less than an hour behind, also when one round fails.
const inventoryInterval = 20 * time.Minute

func (a *Agent) runInventory(ctx context.Context) {
	host := inventory.NewHost(a.cfg.HostMetricsRoot)
	var images *inventory.Images
	if a.docker != nil {
		images = inventory.NewImages(a.docker)
	}
	ticker := time.NewTicker(inventoryInterval)
	defer ticker.Stop()
	for {
		if err := a.sendInventory(ctx, host, images); err != nil {
			log.Printf("sending the installed versions to EveryUp Web failed: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (a *Agent) sendInventory(ctx context.Context, host *inventory.Host, images *inventory.Images) error {
	var report inventory.Report
	report.Host(host.Items())
	if images != nil {
		// The list replaces the last one, so a round without an answer from Docker sends nothing.
		discovered, err := a.docker.ListTargets(ctx)
		if err != nil {
			return err
		}
		selfHost, _ := os.Hostname()
		containers := make([]discovery.Target, 0, len(discovered))
		for _, target := range discovered {
			if !excludedTarget(target, a.cfg.ExcludeNames, selfHost) {
				containers = append(containers, target)
			}
		}
		images.Add(ctx, &report, containers)
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	return a.web.SendInventory(ctx, report.Bytes())
}
