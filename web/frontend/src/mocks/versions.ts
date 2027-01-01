import type { AgentServiceFlat, ManualVersionInput, ObservedService, Server, VersionList, VersionPlace, VersionRow } from '../services/api';
import { ApiError } from '../utils/errors';

/** [이름, 버전, 주요 프로그램인가, 원본 패키지] */
type Item = [name: string, version: string, main?: boolean, source?: string];

const UBUNTU: Item[] = [
  ['Ubuntu', '24.04.3', true], ['Linux kernel', '6.8.0-88-generic', true], ['Python', '3.12.3-0ubuntu2.1', true],
  ['openssl', '3.0.13-0ubuntu3.6'], ['libssl3t64', '3.0.13-0ubuntu3.6', false, 'openssl'], ['openssh-server', '1:9.6p1-3ubuntu13.14', false, 'openssh'], ['curl', '8.5.0-2ubuntu10.6'],
  ['libc6', '2.39-0ubuntu8.6', false, 'glibc'], ['sudo', '1.9.15p5-3ubuntu5.24.04.1'], ['xz-utils', '5.6.1+really5.4.5-1ubuntu0.2'], ['docker-ce', '5:29.1.3-1~ubuntu.24.04~noble'], ['bash', '5.2.21-2ubuntu4'],
];
const ALMA: Item[] = [
  ['AlmaLinux', '9.7', true], ['Linux kernel', '5.14.0-611.13.1.el9_7.x86_64', true], ['Python', '3.9.25-2.el9_7', true],
  ['openssl', '3.5.1-4.el9_7'], ['openssl-libs', '3.5.1-4.el9_7', false, 'openssl'], ['openssh-server', '8.7p1-47.el9_7', false, 'openssh'], ['curl', '7.76.1-35.el9_7'],
  ['glibc', '2.34-231.el9_7'], ['sudo', '1.9.17p1-3.el9_7'], ['xz', '5.2.5-8.el9_0'], ['docker-ce', '29.1.3-1.el9'], ['bash', '5.1.8-9.el9'],
];
const ALPINE: Item[] = [['libssl3', '3.5.4-r0', false, 'openssl'], ['libcrypto3', '3.5.4-r0', false, 'openssl'], ['musl', '1.2.5-r12'], ['busybox', '1.37.0-r20'], ['zlib', '1.3.1-r2']];
const DEBIAN: Item[] = [['openssl', '3.0.17-1~deb12u3'], ['libssl3', '3.0.17-1~deb12u3', false, 'openssl'], ['libc6', '2.36-9+deb12u13', false, 'glibc'], ['zlib1g', '1:1.2.13.dfsg-1', false, 'zlib'], ['bash', '5.2.15-2+b9']];

const WINDOWS: Item[] = [
  ['Windows Server 2022 Standard', '10.0.20348.4405', true], ['.NET', '10.0.1', true], ['.NET Framework', '4.8.04161', true], ['IIS', '10.0', true],
  ['SQL Server', '16.0.4215.2', true], ['7-Zip 25.01 (x64)', '25.01'], ['Microsoft Edge', '143.0.3650.96'], ['Microsoft Visual C++ 2015-2022 Redistributable (x64) - 14.44.35211', '14.44.35211.0'],
];

const HOSTS: Record<string, Item[]> = {
  agent_demo_01: UBUNTU, agent_demo_03: ALMA, agent_demo_04: UBUNTU,
  server_mock_edge_host_01: [...UBUNTU, ['nginx', '1.24.0-2ubuntu7.5', true], ['redis-server', '5:7.0.15-1ubuntu0.24.04.2', true, 'redis']], server_mock_db_primary_01: [...ALMA, ['postgresql-server', '16.11-1.el9_7', true, 'postgresql']],
  server_mock_staging_host_01: UBUNTU, server_mock_batch_host_01: WINDOWS,
};
/** 이미지마다 같은 목록이다. 이미지의 이름으로 찾는다. */
const IMAGES: [image: RegExp, items: Item[]][] = [
  [/^postgres:/, [['PostgreSQL', '16.11', true], ...ALPINE]],
  [/^nginx:/, [['nginx', '1.27.5', true], ...ALPINE]],
  [/^redis:/, [['Redis', '7.4.7', true], ...ALPINE]],
  [/shop\/(api|notifications):/, [['Node.js', '22.21.1', true], ...DEBIAN]],
  [/shop\/(payment-worker|catalog):/, [['Java', '21.0.9+10', true], ...DEBIAN]],
  [/shop\/inventory:/, [['Python', '3.13.11', true], ...DEBIAN]],
];
/** 패키지 목록이 없는 이미지(정적으로 빌드한 프로그램 하나). */
const NO_PACKAGES = /shop\/search:/;
const RUNTIMES: Record<string, Item> = {
  observed_mock_checkout: ['Node.js', '22.21.1', true], observed_mock_orders: ['Node.js', '22.21.1', true], observed_mock_payments: ['Java', '21.0.9+10', true],
  observed_mock_inventory: ['Python', '3.13.11', true], observed_mock_search: ['Go', '1.26.4', true], observed_mock_catalog: ['Java', '17.0.17+10', true],
  observed_mock_billing: ['.NET', '10.0.1', true], observed_mock_notifications: ['Node.js', '20.19.6', true],
};

type Entry = { id: string; name: string; version: string; serverId?: string; place?: string };
let entries: Entry[] = [
  { id: 'version_mock_cache', name: 'Redis', version: '8.4.0', place: '외부 캐시' },
  { id: 'version_mock_oracle', name: 'Oracle Database', version: '19.29', serverId: 'server_mock_db_primary_01' },
];

/** 버전 목록 API. 백엔드와 같다: 처음에는 주요 프로그램만, 검색하면 패키지까지 이름·버전·원본 패키지에서 찾는다. */
export function mockVersionsRoute(endpoint: string, method: string, body: BodyInit | null | undefined,
  { servers, containers, apps, empty }: { servers: Server[]; containers: AgentServiceFlat[]; apps: ObservedService[]; empty: boolean }): unknown {
  const id = endpoint.match(/^\/versions\/([^/?]+)/)?.[1];
  if (method !== 'GET') {
    const index = entries.findIndex((entry) => entry.id === id);
    if (id && index < 0) throw new ApiError('version not found', 'NOT_FOUND', 404);
    if (method === 'DELETE') { entries = entries.filter((entry) => entry.id !== id); return undefined; }
    const entry: Entry = { id: id ?? `version_mock_${Date.now()}`, ...(JSON.parse(String(body)) as ManualVersionInput) };
    const key = (one: Entry) => JSON.stringify([one.name.toLowerCase(), one.version, one.serverId, one.place]);
    if (entries.some((one) => one.id !== entry.id && key(one) === key(entry))) throw new ApiError('the same entry exists', 'VERSION_EXISTS', 409);
    entries = id ? entries.map((one) => (one.id === id ? entry : one)) : [...entries, entry];
    return undefined;
  }
  const params = new URLSearchParams(endpoint.split('?')[1]);
  const words = (params.get('q') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const only = params.get('serverId');
  const serverName = new Map(servers.map((server) => [server.id, server.name]));
  const inScope = (place: { serverId?: string }) => !only || place.serverId === only;
  const rows = new Map<string, VersionRow>();
  const hidden = new Set<string>();
  const silent: VersionPlace[] = [];
  const unread: VersionPlace[] = [];
  const add = (items: Item[], place: VersionPlace) => {
    if (!inScope(place)) return;
    for (const [name, version, main, source] of items) {
      const key = `${name}\n${version}`;
      if (!main) hidden.add(key);
      const text = `${key}\n${source ?? ''}`.toLowerCase();
      if (words.length ? !words.every((word) => text.includes(word)) : !main) continue;
      const row = rows.get(key) ?? { name, version, source, manual: false, places: [] };
      row.places.push(place);
      rows.set(key, row);
    }
  };
  for (const server of servers) {
    const place: VersionPlace = { kind: 'server', name: server.name, serverId: server.id, serverName: server.name };
    if (HOSTS[server.id]) add(HOSTS[server.id], place);
    else if (inScope(place)) silent.push(place);
  }
  for (const container of containers) {
    if (!serverName.has(container.agentId)) continue;
    const place: VersionPlace = { kind: 'container', id: container.key, name: container.name, serverId: container.agentId, serverName: serverName.get(container.agentId) };
    if (NO_PACKAGES.test(container.image ?? '')) { add([['Go', '1.26.4', true]], place); if (inScope(place)) unread.push(place); }
    add(IMAGES.find(([image]) => image.test(container.image ?? ''))?.[1] ?? [], place);
  }
  for (const app of apps) if (RUNTIMES[app.id]) add([RUNTIMES[app.id]], { kind: 'app', id: app.id, name: app.name, serverId: app.serverId, serverName: serverName.get(app.serverId) });
  const manual = empty ? entries.filter((entry) => !['version_mock_cache', 'version_mock_oracle'].includes(entry.id)) : entries;
  const all = [...rows.values(), ...manual.filter((entry) => inScope(entry) && words.every((word) => `${entry.name}\n${entry.version}`.toLowerCase().includes(word)))
    .map((entry): VersionRow => ({ id: entry.id, name: entry.name, version: entry.version, manual: true,
      places: [entry.serverId ? { kind: 'server', name: serverName.get(entry.serverId) ?? '', serverId: entry.serverId, serverName: serverName.get(entry.serverId) } : { kind: 'other', name: entry.place ?? '' }] }))];
  const rank = ({ name }: VersionRow) => !words[0] ? 0 : name.toLowerCase() === words[0] ? 0 : name.toLowerCase().startsWith(words[0]) ? 1 : name.toLowerCase().includes(words[0]) ? 2 : 3;
  all.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  return { rows: all.slice(0, Number(params.get('limit') ?? 100)), total: all.length, ...(words.length ? {} : { packages: hidden.size }), silent, unread } satisfies VersionList;
}
