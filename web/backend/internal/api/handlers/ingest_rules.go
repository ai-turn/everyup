package handlers

import (
	"log"

	"github.com/aiturn/everyup/internal/models"
)

// forEachRule calls apply for each item of an ingested batch with each rule of the item's service. One
// batch can hold several services (eBPF instrumentation sends all containers together) and a rule may
// target one of them, so the rules are looked up per service, once each. Logs, API requests and
// metrics all go through here.
func forEachRule[T any](items []T, serviceOf func(T) string, load func(serviceName string) ([]models.AlertRule, error), apply func(T, models.AlertRule)) {
	rules := make(map[string][]models.AlertRule)
	for _, item := range items {
		name := serviceOf(item)
		if _, ok := rules[name]; !ok {
			loaded, err := load(name)
			if err != nil {
				log.Printf("[Ingest] failed to load alert rules for %s: %v", name, err)
			}
			rules[name] = loaded
		}
		for _, rule := range rules[name] {
			apply(item, rule)
		}
	}
}
