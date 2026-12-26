import type { MaintenanceInput, MaintenanceWindow, UptimeMonitor } from '../../services/api';
import { browserTimezone } from './maintenanceText';

// 점검 추가 창의 처음 값과 검증, 목록의 탭 나누기. 화면 없이 시험할 수 있게 컴포넌트 밖에 둔다.

/** 다음 정각부터 durationMs 동안. 새 점검과 `다시 만들기`의 기본 시각이다. */
function nextHour(durationMs = 3_600_000): Pick<MaintenanceInput, 'startsAt' | 'endsAt'> {
  const start = new Date();
  start.setHours(start.getHours() + 1, 0, 0, 0);
  return { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + durationMs).toISOString() };
}

/** 지금 있는 서버·모니터의 ID. 받지 못했으면 null이다(그때는 초안의 대상을 거르지 않는다). */
export type KnownTargets = { serverIds: Set<string>; monitorIds: Set<string> } | null;

/**
 * 추가 창의 처음 값. copy면 같은 조건으로 다시 만든다(지난 점검은 수정할 수 없다).
 * known이 있으면 그사이 삭제된 대상의 ID를 뺀다: 고르기 목록에는 보이지 않는데 개수에는 들어가 검증을 지나고,
 * 서버가 `입력값이 올바르지 않습니다`로 거절해 무엇을 고칠지 알 수 없었다. 빼고 나면 0개일 때 `대상` 칸이 오류를 짚는다.
 */
export function draftOf(window?: MaintenanceWindow, copy = false, known: KnownTargets = null): MaintenanceInput {
  if (!window) {
    return { name: '', serverIds: [], monitorIds: [], repeat: 'once', ...nextHour(), weekdays: [], startTime: '03:00', endTime: '04:00',
      timezone: browserTimezone(), suppressAlerts: true };
  }
  const draft: MaintenanceInput = {
    name: window.name,
    serverIds: known ? window.serverIds.filter((id) => known.serverIds.has(id)) : window.serverIds,
    monitorIds: known ? window.monitorIds.filter((id) => known.monitorIds.has(id)) : window.monitorIds,
    repeat: window.repeat,
    // 매주 점검의 startsAt·endsAt은 적용 기간이라 칸에 넣지 않는다. `한 번`으로 바꾸면 새 점검의 기본 시각이 보인다.
    ...(window.repeat === 'once' ? { startsAt: window.startsAt, endsAt: window.endsAt } : nextHour()), weekdays: window.weekdays,
    startTime: window.startTime ?? '03:00', endTime: window.endTime ?? '04:00',
    timezone: window.timezone, suppressAlerts: window.suppressAlerts,
  };
  if (copy && window.repeat === 'once' && window.startsAt && window.endsAt) {
    Object.assign(draft, nextHour(Date.parse(window.endsAt) - Date.parse(window.startsAt)));
  }
  return draft;
}

const minutesOf = (clock?: string) => {
  const [h, m] = (clock ?? '').split(':').map(Number);
  return h * 60 + m;
};

/** 정해 둔 길이(ms). 비었거나 종료가 시작보다 늦지 않으면 undefined다. */
export function runLength(draft: Pick<MaintenanceInput, 'repeat' | 'startsAt' | 'endsAt' | 'startTime' | 'endTime'>): number | undefined {
  const ms = draft.repeat === 'once'
    ? Date.parse(draft.endsAt ?? '') - Date.parse(draft.startsAt ?? '')
    : ((minutesOf(draft.endTime) - minutesOf(draft.startTime) + 1440) % 1440) * 60_000;
  return ms > 0 ? ms : undefined;
}

/** 시작을 옮긴 값. 길이를 지켜 종료도 옮긴다. 길이를 모르거나 시작을 지웠으면 종료는 그대로다. start는 한 번이면 ISO, 매주면 `HH:MM`. */
export function moveStart(repeat: MaintenanceInput['repeat'], start: string | undefined, length: number | undefined): Partial<MaintenanceInput> {
  if (repeat === 'once') return { startsAt: start, ...(start && length && { endsAt: new Date(Date.parse(start) + length).toISOString() }) };
  if (!start || !length) return { startTime: start };
  const end = (minutesOf(start) + length / 60_000) % 1440;
  return { startTime: start, endTime: [Math.floor(end / 60), end % 60].map((n) => String(n).padStart(2, '0')).join(':') };
}

/** 고른 서버에 이미 든 모니터를 뺀 초안. 저장과 요약이 이것을 쓴다(창에서는 그 모니터를 체크된 채 잠근다). */
export function withoutIncluded(draft: MaintenanceInput, monitors: Pick<UptimeMonitor, 'id' | 'serverId'>[]): MaintenanceInput {
  const included = new Set(monitors.filter((monitor) => draft.serverIds.includes(monitor.serverId)).map((monitor) => monitor.id));
  return { ...draft, monitorIds: draft.monitorIds.filter((id) => !included.has(id)) };
}

export type DraftErrors = Partial<Record<'name' | 'targets' | 'start' | 'end' | 'weekdays', string>>;

// 문구는 마침표 없이 할 일을 말한다(DESIGN.md §6). 시간 오류는 고칠 칸 하나에만 둔다.
export function validateDraft(draft: MaintenanceInput, now = Date.now()): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = '이름을 입력하세요';
  if (draft.serverIds.length + draft.monitorIds.length === 0) errors.targets = '대상을 하나 이상 선택하세요';
  const [start, end] = draft.repeat === 'once' ? [draft.startsAt, draft.endsAt] : [draft.startTime, draft.endTime];
  if (!start) errors.start = end ? '시작 시각을 입력하세요' : '시작 시각과 종료 시각을 입력하세요';
  else if (!end) errors.end = '종료 시각을 입력하세요';
  else if (draft.repeat === 'once') {
    if (Date.parse(end) <= Date.parse(start)) errors.end = '종료 시각을 시작 시각보다 늦게 설정하세요';
    else if (Date.parse(end) <= now) errors.end = '이미 지난 시각입니다. 종료 시각을 현재 시각 이후로 설정하세요';
  } else if (start === end) errors.end = '종료 시각을 시작 시각과 다르게 설정하세요';
  if (draft.repeat === 'weekly' && draft.weekdays.length === 0) errors.weekdays = '요일을 하나 이상 선택하세요';
  return errors;
}

export type MaintenanceTab = 'current' | 'past';
export const PAST_DAYS = 30;

/** 탭마다의 점검. 진행 중과 예정은 한 목록이고 진행 중이 먼저다. 지난 점검은 끝난 지 30일 안의 것만 보인다(그보다 오래된 것도 업타임 띠와 장애 이력에는 남는다). */
export function maintenanceTabs(windows: MaintenanceWindow[], now = Date.now()): Record<MaintenanceTab, MaintenanceWindow[]> {
  const soonest = (a: MaintenanceWindow, b: MaintenanceWindow) => Date.parse(a.occurrence?.startsAt ?? '') - Date.parse(b.occurrence?.startsAt ?? '');
  return {
    current: [...windows.filter((w) => w.state === 'active').sort(soonest), ...windows.filter((w) => w.state === 'upcoming').sort(soonest)],
    past: windows.filter((w) => w.state === 'past' && w.occurrence && now - Date.parse(w.occurrence.endsAt) <= PAST_DAYS * 86_400_000)
      .sort((a, b) => soonest(b, a)),
  };
}

