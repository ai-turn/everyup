package webclient

import (
	"context"
	"time"

	collectormetricspb "go.opentelemetry.io/proto/otlp/collector/metrics/v1"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	metricspb "go.opentelemetry.io/proto/otlp/metrics/v1"
	resourcepb "go.opentelemetry.io/proto/otlp/resource/v1"
	"google.golang.org/protobuf/proto"
)

// Gauge is one metric with a value per service (service.name → value).
type Gauge struct {
	Name, Unit string
	Values     map[string]float64
}

// SendOTLPGauges posts gauges measured at the same time to the web metrics endpoint in one request. They
// land in each service's metrics view like any app-exported metric.
func (c *Client) SendOTLPGauges(ctx context.Context, at time.Time, gauges ...Gauge) error {
	at = at.Truncate(time.Second) // Web stores the time as text in the row and in every index
	services := map[string]*metricspb.ScopeMetrics{}
	req := &collectormetricspb.ExportMetricsServiceRequest{}
	for _, gauge := range gauges {
		for service, value := range gauge.Values {
			scope := services[service]
			if scope == nil {
				scope = &metricspb.ScopeMetrics{}
				services[service] = scope
				req.ResourceMetrics = append(req.ResourceMetrics, &metricspb.ResourceMetrics{
					Resource:     &resourcepb.Resource{Attributes: []*commonpb.KeyValue{{Key: "service.name", Value: stringValue(service)}}},
					ScopeMetrics: []*metricspb.ScopeMetrics{scope},
				})
			}
			scope.Metrics = append(scope.Metrics, &metricspb.Metric{
				Name: gauge.Name,
				Unit: gauge.Unit,
				Data: &metricspb.Metric_Gauge{Gauge: &metricspb.Gauge{DataPoints: []*metricspb.NumberDataPoint{{
					TimeUnixNano: uint64(at.UnixNano()),
					Value:        &metricspb.NumberDataPoint_AsDouble{AsDouble: value},
				}}}},
			})
		}
	}
	if len(req.ResourceMetrics) == 0 {
		return nil
	}
	data, err := proto.Marshal(req)
	if err != nil {
		return err
	}
	return c.SendOTLPProtobuf(ctx, "metrics", data)
}
