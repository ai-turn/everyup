import type { TimelineIncident } from '../services/api/agents';
import type { UptimeMonitor, UptimeMonitorHistory } from '../services/api/services';
import type { PublicIncident, PublicMonitorStatus, PublicStatusItem, PublicStatusPage, StatusPage, StatusPageEntry, StatusPageInput, StatusPageSummary } from '../services/api/statusPages';
import { ApiError } from '../utils/errors';

type Route = <T>(endpoint: string, method?: string, body?: BodyInit | null) => T;

// 데모의 상태 페이지 하나. 데모 모니터 중 셋을 공개해 두어 /status/demo가 바로 열린다. 편집은 탭을 닫으면 사라진다.
const pages = new Map<number, StatusPage & { logo?: string }>();
let nextId = 2;

function seed(monitors: UptimeMonitor[]) {
  if (pages.size > 0) return;
  const pick = monitors.filter((m) => m.isActive).slice(0, 3);
  pages.set(1, {
    id: 1, slug: 'demo', name: 'Acme 커머스', hasLogo: false, theme: 'visitor', timezone: 'Asia/Seoul', published: true,
    showUptime: true, showIncidents: true, showMaintenance: true, showResponseTime: false, updatedAt: new Date().toISOString(),
    entries: [{ name: '서비스' }, ...pick.map((m) => ({ serviceId: m.id, name: m.name }))],
  });
}

// 서버의 badgeSlug와 같은 규칙(handlers/status_pages.go badgeSlug).
function badgeSlug(name: string): string {
  const slug = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join('-');
  return slug || 'monitor';
}

function withSlugs(page: StatusPage): StatusPage {
  const used = new Set<string>();
  const entries: StatusPageEntry[] = page.entries.map((entry) => {
    if (!entry.serviceId) return { name: entry.name };
    const base = badgeSlug(entry.name);
    let slug = base;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
    used.add(slug);
    return { ...entry, badgeSlug: slug };
  });
  const { logo, ...rest } = page as StatusPage & { logo?: string };
  return { ...rest, hasLogo: Boolean(logo), entries };
}

const STATUS: Partial<Record<UptimeMonitor['status'], PublicMonitorStatus>> = { healthy: 'up', unhealthy: 'down' };

function publicPayload(page: StatusPage & { logo?: string }, route: Route): PublicStatusPage {
  const monitors = new Map(route<UptimeMonitor[]>('/services?type=http,tcp,icmp,push').map((m) => [m.id, m]));
  const incidents: PublicIncident[] = [];
  let lastCheckAt: string | undefined;
  const items = page.entries.flatMap((entry): PublicStatusItem[] => {
    if (!entry.serviceId) return [{ section: entry.name }];
    const monitor = monitors.get(entry.serviceId);
    if (!monitor) return [];
    const history = route<UptimeMonitorHistory>(`/services/${monitor.id}/uptime?days=90`);
    const episodes = route<TimelineIncident[]>(`/services/${monitor.id}/incidents?days=30&limit=50`);
    const status: PublicMonitorStatus = monitor.isActive ? STATUS[monitor.status] ?? 'pending' : 'paused';
    for (const episode of episodes) {
      if (!episode.active || status === 'down') incidents.push({ monitor: entry.name, startedAt: episode.startedAt, endedAt: episode.active ? undefined : episode.endedAt });
    }
    if (monitor.lastCheckAt && (!lastCheckAt || monitor.lastCheckAt > lastCheckAt)) lastCheckAt = monitor.lastCheckAt;
    return [{
      monitor: {
        name: entry.name, status, uptime: history.days.length ? history.percentage : null,
        days: history.days.map(({ date, uptime }) => ({ date, uptime })),
        downSince: status === 'down' ? episodes.find((e) => e.active)?.startedAt : undefined,
        responseTimes: page.showResponseTime && monitor.latencyHistory
          ? monitor.latencyHistory.map((ms, i, all) => ({ time: new Date(Date.now() - (all.length - 1 - i) * 3_600_000).toISOString(), ms }))
          : undefined,
      },
    }];
  });
  return {
    name: page.name, logoUrl: page.logo, theme: page.theme, timezone: page.timezone,
    showUptime: page.showUptime, showIncidents: page.showIncidents, showMaintenance: page.showMaintenance, showResponseTime: page.showResponseTime,
    items, incidents: incidents.filter((i) => page.showIncidents || !i.endedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    lastCheckAt, generatedAt: new Date().toISOString(),
  };
}

/** 상태 페이지 경로면 응답을, 아니면 undefined를 돌려준다. */
export function statusPagesMock(endpoint: string, method: string, body: BodyInit | null | undefined, route: Route): unknown {
  if (!endpoint.startsWith('/status-pages') && !endpoint.startsWith('/public/status/')) return undefined;
  seed(route<UptimeMonitor[]>('/services?type=http,tcp,icmp,push'));
  const input = typeof body === 'string' ? JSON.parse(body) : {};

  const publicMatch = endpoint.match(/^\/public\/status\/([^/?]+)$/);
  if (publicMatch) {
    const page = [...pages.values()].find((p) => p.slug === decodeURIComponent(publicMatch[1]) && p.published);
    if (!page) throw new ApiError('status page not found', 'NOT_FOUND', 404);
    return publicPayload(page, route);
  }
  if (endpoint === '/status-pages' && method === 'GET') {
    return [...pages.values()].map((p): StatusPageSummary => ({ id: p.id, slug: p.slug, name: p.name, published: p.published, monitorCount: p.entries.filter((e) => e.serviceId).length }));
  }
  if (endpoint === '/status-pages' && method === 'POST') {
    const id = nextId++;
    let slug = 'status';
    for (let n = 2; [...pages.values()].some((p) => p.slug === slug); n++) slug = `status-${n}`;
    pages.set(id, {
      id, slug, name: input.name || '상태 페이지', hasLogo: false, theme: 'visitor', timezone: input.timezone || 'UTC', published: false,
      showUptime: true, showIncidents: true, showMaintenance: true, showResponseTime: false, entries: [], updatedAt: new Date().toISOString(),
    });
    return withSlugs(pages.get(id)!);
  }
  const match = endpoint.match(/^\/status-pages\/(\d+)(\/preview)?$/);
  const page = match ? pages.get(Number(match[1])) : undefined;
  if (!match || !page) throw new ApiError('status page not found', 'NOT_FOUND', 404);
  if (match[2]) return publicPayload(page, route);
  if (method === 'DELETE') { pages.delete(page.id); return undefined; }
  if (method === 'PUT') {
    const next = input as StatusPageInput;
    if (!/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(next.slug)) throw new ApiError('slug must be 1-40 lowercase letters, digits or hyphens', 'VALIDATION_ERROR', 400);
    if ([...pages.values()].some((p) => p.id !== page.id && p.slug === next.slug)) throw new ApiError('slug is already used by another status page', 'VALIDATION_ERROR', 400);
    const logo = next.logo === undefined ? page.logo : next.logo || undefined;
    pages.set(page.id, { ...page, ...next, id: page.id, logo, hasLogo: Boolean(logo), updatedAt: new Date().toISOString() });
  }
  return withSlugs(pages.get(page.id)!);
}
