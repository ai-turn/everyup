import type { ConnectedAgent, AgentServiceFlat, ObservedService, InfrastructureResource, UptimeMonitor } from '../services/api';

const now = Date.now();
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

export const additionalAgents: ConnectedAgent[] = [
  { id: 'agent_demo_03', name: 'worker-cluster', version: '0.3.0', lastSeenAt: ago(0.2), createdAt: ago(20_160), updatedAt: ago(0.2), profile: { kind: 'all-in-one', capabilities: ['uptime', 'logs', 'infrastructure', 'api', 'metrics'] } },
  // db-primary-01에 합쳐진 Docker Collector(혼합 서버: 직접 연결 앱 + 컨테이너). 로그와 메트릭만 모아 서버의 인프라 출처는 그대로다.
  { id: 'agent_demo_05', name: 'db-sidecars', serverId: 'server_mock_db_primary_01', version: '0.3.0', lastSeenAt: ago(0.3), createdAt: ago(4320), updatedAt: ago(0.3), profile: { kind: 'custom', capabilities: ['logs', 'metrics'] } },
  { id: 'agent_demo_04', name: 'edge-node', version: '0.3.0', lastSeenAt: ago(0.4), createdAt: ago(8640), updatedAt: ago(0.4), profile: { kind: 'all-in-one', capabilities: ['uptime', 'logs', 'infrastructure', 'api', 'metrics'] } },
];

export const additionalDockerServices: AgentServiceFlat[] = [
  { agentId: 'agent_demo_03', agentName: 'worker-cluster', key: 'jobs:catalog-worker', name: 'jobs/catalog-worker', runtime: 'java', checkType: 'http', endpoint: 'http://catalog-worker:8081/health', image: 'ghcr.io/shop/catalog:3.2.0', lastLatency: '320ms' },
  { agentId: 'agent_demo_03', agentName: 'worker-cluster', key: 'jobs:notification-worker', name: 'jobs/notification-worker', runtime: 'node', checkType: 'docker', endpoint: '', image: 'ghcr.io/shop/notifications:1.12.0', lastLatency: '0s' },
  { agentId: 'agent_demo_03', agentName: 'worker-cluster', key: 'redis', name: 'redis', checkType: 'tcp', endpoint: 'redis:6379', image: 'redis:7-alpine', lastLatency: '3ms' },
  // edge-node: 프로젝트가 둘이고 서비스 이름 api가 둘 다 있다.
  { agentId: 'agent_demo_04', agentName: 'edge-node', key: 'search:nginx', name: 'search/nginx', checkType: 'http', endpoint: 'http://nginx/health', image: 'nginx:1.27-alpine', lastLatency: '12ms' },
  { agentId: 'agent_demo_04', agentName: 'edge-node', key: 'search:api', name: 'search/api', runtime: 'go', checkType: 'http', endpoint: 'http://api:8080/health', image: 'ghcr.io/shop/search:2.1.0', lastLatency: '67ms' },
  { agentId: 'agent_demo_04', agentName: 'edge-node', key: 'inventory:api', name: 'inventory/api', runtime: 'python', checkType: 'http', endpoint: 'http://api:8000/health', image: 'ghcr.io/shop/inventory:0.9.4', lastLatency: '32ms' },
  { agentId: 'agent_demo_05', agentName: 'db-sidecars', key: 'db:pgbouncer', name: 'db/pgbouncer', checkType: 'tcp', endpoint: 'pgbouncer:6432', image: 'bitnami/pgbouncer:1.23.1', lastLatency: '2ms' },
  { agentId: 'agent_demo_05', agentName: 'db-sidecars', key: 'db:backup-runner', name: 'db/backup-runner', checkType: 'tcp', endpoint: 'backup-runner:9187', image: 'ghcr.io/shop/backup-runner:0.4.2', lastLatency: '4ms' },
].map(service => ({ ...service, healthy: true, seen: true, silenced: false, restartCount: 0, startedAt: ago(4320), lastStatus: service.checkType === 'http' ? 200 : 0, observedAt: ago(0.3), updatedAt: ago(0.3) }));

export const additionalObservedServices: ObservedService[] = ([
  { id: 'observed_mock_orders', name: 'orders-api', serverId: 'server_mock_edge_host_01', signals: ['logs', 'traces', 'metrics'] },
  { id: 'observed_mock_inventory', name: 'inventory-api', serverId: 'server_mock_inventory_api', signals: ['logs', 'traces', 'metrics'] },
  { id: 'observed_mock_notifications', name: 'notification-worker', serverId: 'server_mock_batch_host_01', signals: ['logs', 'metrics'] },
  { id: 'observed_mock_search', name: 'search-api', serverId: 'server_mock_staging_host_01', signals: ['logs', 'traces'] },
  { id: 'observed_mock_billing', name: 'billing-worker', serverId: 'server_mock_batch_host_01', signals: ['logs', 'metrics'] },
] satisfies Pick<ObservedService, 'id' | 'name' | 'serverId' | 'signals'>[])
  .map((service, i) => ({ ...service, isActive: true, logLevelFilter: ['error', 'warn', 'info'], apiKeyMasked: `evup_****${4010 + i}`, lastSeenAt: ago(0.3 + i * 0.1), createdAt: ago(7200 + i * 1440), updatedAt: ago(0.3) }));

export const additionalInfrastructure: InfrastructureResource[] = [
  { id: 'infra_mock_db_01', name: 'db-primary-01', serverId: 'server_mock_db_primary_01', cpuUsage: 48.2, memoryUsage: 84.6, diskUsage: 68.3 },
  { id: 'infra_mock_worker_01', name: 'batch-host-01', serverId: 'server_mock_batch_host_01', cpuUsage: 76.1, memoryUsage: 62.4, diskUsage: 35.7 },
  { id: 'infra_mock_staging_01', name: 'staging-host-01', serverId: 'server_mock_staging_host_01', cpuUsage: 18.5, memoryUsage: 31.8, diskUsage: 22.1 },
].map((resource, i) => ({ ...resource, adapter: 'otel-collector', isActive: true, apiKeyMasked: `evup_****${5200 + i}`, lastSeenAt: ago(0.3), createdAt: ago(8640), updatedAt: ago(0.3) }));

export const additionalMonitors: UptimeMonitor[] = ([
  { id: 'uptime_mock_payments', name: 'Payment endpoint', serverId: 'server_mock_payments_api', type: 'http', url: 'https://payments.example.com/health', responseTime: 320, uptime: 99.72 },
  { id: 'uptime_mock_docs', name: 'Documentation', serverId: 'server_mock_staging_host_01', type: 'http', url: 'https://docs.example.com', responseTime: 86, uptime: 100 },
  { id: 'uptime_mock_database', name: 'Orders PostgreSQL', serverId: 'server_mock_batch_host_01', type: 'tcp', url: 'orders-db.example.com', port: 5432, responseTime: 8, uptime: 99.99 },
  { id: 'uptime_mock_status', name: 'Public status', serverId: 'server_mock_public_status', type: 'http', url: 'https://status.example.com', responseTime: 54, uptime: 100, keyword: 'All systems operational', keywordMode: 'contains' },
] satisfies Pick<UptimeMonitor, 'id' | 'name' | 'serverId' | 'type' | 'url' | 'port' | 'responseTime' | 'uptime' | 'keyword' | 'keywordMode'>[])
  .map((monitor, index) => ({ ...monitor, isActive: true, method: 'GET', expectedStatus: 200, timeout: 5000, interval: 30, status: 'healthy', lastCheckAt: ago(0.2), latencyHistory: Array.from({ length: 24 }, (_, i) => Math.round(monitor.responseTime! * (1 + Math.sin((i + index) / 4) * 0.2))), certExpiresAt: monitor.type === 'http' ? new Date(now + (45 + index * 12) * 86_400_000).toISOString() : undefined }));
