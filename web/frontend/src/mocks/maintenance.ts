import type { ActiveMaintenance, MaintenanceInput, MaintenanceOccurrence, MaintenanceWindow, MonitorMaintenance, Server, UptimeMonitor } from '../services/api';
import { ApiError } from '../utils/errors';

// 데모의 점검 시간. 백엔드(models/maintenance.go)와 같은 규칙을 브라우저 시간대로 흉내 낸다:
// 매주 반복은 요일 + HH:MM, 종료가 시작보다 이르면 다음 날 끝난다. 매주 점검의 startsAt·endsAt은 적용 기간이고,
// 끝내거나 일정을 바꾸면 지금 행은 지금 끝나고 새 행이 이어받는다. 지난 점검은 수정할 수 없다.
// 진행 중인 데모 점검은 두지 않는다: 모니터 상태와 서버 상태가 바뀌어 다른 데모 화면의 기대값이 흔들린다.

const DAY = 86_400_000;
const now = Date.now();
const at = (ms: number) => new Date(ms).toISOString();
const pastStart = new Date(now - 10 * DAY); pastStart.setHours(2, 0, 0, 0);

/** 주간 재시작의 일정을 바꾼 때. 그 전 일정은 지난 점검에 남아 있다. */
const rescheduled = at(now - 11 * DAY);

type Stored = MaintenanceInput & { id: string; createdAt: string; updatedAt: string };

const windows: Stored[] = [
  { id: 'maintenance_mock_weekly', name: '주간 재시작', serverIds: ['server_mock_batch_host_01'], monitorIds: [], repeat: 'weekly', weekdays: [0], startTime: '03:00', endTime: '03:30',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', suppressAlerts: true, startsAt: rescheduled, createdAt: rescheduled, updatedAt: rescheduled },
  { id: 'maintenance_mock_weekly_before', name: '주간 재시작', serverIds: ['server_mock_batch_host_01'], monitorIds: [], repeat: 'weekly', weekdays: [0], startTime: '02:00', endTime: '04:00',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', suppressAlerts: true, endsAt: rescheduled, createdAt: at(now - 30 * DAY), updatedAt: rescheduled },
  { id: 'maintenance_mock_mail', name: '메일 릴레이 인증서 교체', serverIds: [], monitorIds: ['uptime_mock_smtp'], repeat: 'once',
    startsAt: at(pastStart.getTime()), endsAt: at(pastStart.getTime() + 30 * 60_000), weekdays: [],
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', suppressAlerts: true, createdAt: at(now - 12 * DAY), updatedAt: at(now - 12 * DAY) },
];

function occurrences(w: Stored, from: number, to: number): MaintenanceOccurrence[] {
  if (w.repeat === 'once') {
    return w.startsAt && w.endsAt && Date.parse(w.endsAt) > from && Date.parse(w.startsAt) < to ? [{ startsAt: w.startsAt, endsAt: w.endsAt }] : [];
  }
  const [sh, sm] = (w.startTime ?? '00:00').split(':').map(Number);
  const [eh, em] = (w.endTime ?? '00:00').split(':').map(Number);
  const out: MaintenanceOccurrence[] = [];
  const day = new Date(from - DAY); day.setHours(0, 0, 0, 0);
  for (; day.getTime() < to; day.setDate(day.getDate() + 1)) {
    if (!w.weekdays.includes(day.getDay())) continue;
    const start = new Date(day); start.setHours(sh, sm);
    const end = new Date(day); end.setHours(eh, em);
    if (end <= start) end.setDate(end.getDate() + 1);
    if (end.getTime() <= Date.parse(w.createdAt)) continue;
    const s = Math.max(start.getTime(), w.startsAt ? Date.parse(w.startsAt) : 0);
    const e = Math.min(end.getTime(), w.endsAt ? Date.parse(w.endsAt) : Infinity);
    if (e > s && e > from && s < to) out.push({ startsAt: at(s), endsAt: at(e) });
  }
  return out;
}

const covers = (w: Stored, monitor: Pick<UptimeMonitor, 'id' | 'serverId'>) => w.monitorIds.includes(monitor.id) || w.serverIds.includes(monitor.serverId);
const activeRun = (w: Stored, t = Date.now()) => occurrences(w, t - 2 * DAY, t + 1).find((o) => Date.parse(o.startsAt) <= t && t < Date.parse(o.endsAt));

const lastRun = (w: Stored, t = Date.now()) => {
  const until = Math.min(t, w.endsAt ? Date.parse(w.endsAt) : t);
  return occurrences(w, until - 8 * DAY, until).pop();
};

function view(w: Stored, servers: Server[], monitors: UptimeMonitor[]): MaintenanceWindow {
  const t = Date.now();
  const active = activeRun(w, t);
  const next = occurrences(w, t, t + 8 * DAY).find((o) => Date.parse(o.endsAt) > t);
  const state = active ? 'active' : next ? 'upcoming' : 'past';
  const occurrence = active ?? next ?? lastRun(w, t);
  const targets = [
    ...servers.filter((s) => w.serverIds.includes(s.id)).map((s) => ({ kind: 'server' as const, id: s.id, name: s.name, monitorCount: monitors.filter((m) => m.serverId === s.id).length })),
    ...monitors.filter((m) => w.monitorIds.includes(m.id) && !w.serverIds.includes(m.serverId)).map((m) => ({ kind: 'monitor' as const, id: m.id, name: m.name })),
  ];
  return { ...w, state, occurrence, targets, monitorCount: monitors.filter((m) => covers(w, m)).length };
}

/** 지금 이 모니터가 들어 있는 점검(알림을 끄는 것이 먼저). 서버는 `{ id: '', serverId }`로 묻는다. */
export function mockActiveMaintenance(monitor: Pick<UptimeMonitor, 'id' | 'serverId'>): ActiveMaintenance | undefined {
  const runs = windows.filter((w) => covers(w, monitor)).flatMap((w) => {
    const run = activeRun(w);
    return run ? [{ id: w.id, name: w.name, startsAt: run.startsAt, endsAt: run.endsAt, suppressAlerts: w.suppressAlerts }] : [];
  });
  return runs.sort((a, b) => Number(b.suppressAlerts) - Number(a.suppressAlerts))[0];
}

/** 점검 시간 API. 처리하지 않는 요청이면 undefined. */
export function mockMaintenanceRoute(endpoint: string, method: string, body: BodyInit | null | undefined, servers: Server[], monitors: UptimeMonitor[]): unknown {
  const runsMatch = endpoint.match(/^\/services\/([^/]+)\/maintenance(?:\?|$)/);
  if (runsMatch && method === 'GET') {
    const monitor = monitors.find((m) => m.id === runsMatch[1]);
    if (!monitor) return [];
    const t = Date.now();
    return windows.filter((w) => covers(w, monitor))
      .flatMap((w) => occurrences(w, t - 90 * DAY, t).map((o): MonitorMaintenance => ({
        windowId: w.id, name: w.name, ...o, active: Date.parse(o.startsAt) <= t && t < Date.parse(o.endsAt), checks: 0, failures: 0,
      })))
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  }
  const itemMatch = endpoint.match(/^\/maintenance-windows(?:\/([^/?]+)(\/end)?)?$/);
  if (!itemMatch) return undefined;
  const id = itemMatch[1];
  const input = () => {
    const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as MaintenanceInput;
    return parsed.repeat === 'weekly' ? { ...parsed, startsAt: undefined, endsAt: undefined } : parsed;
  };
  if (method === 'GET' && !id) return windows.map((w) => view(w, servers, monitors)).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  if (method === 'POST' && !id) {
    const stamp = at(Date.now());
    const created: Stored = { ...input(), id: `maintenance_mock_${Date.now()}`, createdAt: stamp, updatedAt: stamp };
    windows.push(created);
    return view(created, servers, monitors);
  }
  const index = windows.findIndex((w) => w.id === id);
  if (index === -1) throw new ApiError('maintenance window not found', 'NOT_FOUND', 404);
  const current = windows[index];
  const stamp = at(Date.now());
  /** 지금 행을 지금 끝내고 next가 이어받는다. */
  const replaceWith = (next: Stored) => {
    windows[index] = { ...current, endsAt: stamp, updatedAt: stamp };
    windows.push(next);
    return view(next, servers, monitors);
  };
  const newRow = { id: `maintenance_mock_${Date.now()}`, createdAt: stamp, updatedAt: stamp };
  if (method === 'POST' && itemMatch[2]) {
    const run = activeRun(current);
    if (!run) throw new ApiError('the maintenance window is not in progress', 'MAINTENANCE_NOT_ACTIVE', 409);
    if (current.repeat === 'weekly') return replaceWith({ ...current, ...newRow, startsAt: run.endsAt });
    windows[index] = { ...current, endsAt: stamp, updatedAt: stamp };
    return view(windows[index], servers, monitors);
  }
  if (method === 'PUT') {
    if (view(current, servers, monitors).state === 'past') throw new ApiError('a maintenance window that has ended cannot be changed', 'MAINTENANCE_ENDED', 409);
    const next = input();
    const schedule = (w: MaintenanceInput) => JSON.stringify([w.repeat, ...(w.repeat === 'weekly' ? [[...w.weekdays].sort(), w.startTime, w.endTime, w.timezone] : [])]);
    const covered = (w: MaintenanceInput) => JSON.stringify([[...w.serverIds].sort(), monitors.filter((m) => w.monitorIds.includes(m.id) && !w.serverIds.includes(m.serverId)).map((m) => m.id)]);
    const newSchedule = schedule(current) !== schedule(next);
    const newTargets = covered(current) !== covered(next);
    if (next.repeat === 'weekly') {
      if (current.repeat === 'weekly') next.startsAt = current.startsAt;
      if ((newSchedule || newTargets) && !(next.startsAt && next.startsAt > stamp)) next.startsAt = stamp;
    }
    if ((newSchedule || (current.repeat === 'weekly' && newTargets)) && lastRun(current)) return replaceWith({ ...next, ...newRow });
    windows[index] = { ...current, ...next, updatedAt: stamp };
    return view(windows[index], servers, monitors);
  }
  if (method === 'DELETE') {
    windows.splice(index, 1);
    return undefined;
  }
  return undefined;
}
