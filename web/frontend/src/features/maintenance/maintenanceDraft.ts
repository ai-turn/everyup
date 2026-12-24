import type { MaintenanceInput, MaintenanceWindow } from '../../services/api';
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
    startsAt: window.startsAt, endsAt: window.endsAt, weekdays: window.weekdays,
    startTime: window.startTime ?? '03:00', endTime: window.endTime ?? '04:00',
    timezone: window.timezone, suppressAlerts: window.suppressAlerts,
  };
  if (copy && window.repeat === 'once' && window.startsAt && window.endsAt) {
    Object.assign(draft, nextHour(Date.parse(window.endsAt) - Date.parse(window.startsAt)));
  }
  return draft;
}

export type DraftErrors = Partial<Record<'name' | 'targets' | 'time' | 'weekdays', string>>;

// 문구는 마침표 없이 할 일을 말한다(DESIGN.md §6). 비어 있으면 빈 칸만 짚는다.
export function validateDraft(draft: MaintenanceInput, now = Date.now()): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = '이름을 입력하세요';
  if (draft.serverIds.length + draft.monitorIds.length === 0) errors.targets = '대상을 하나 이상 선택하세요';
  const [start, end] = draft.repeat === 'once' ? [draft.startsAt, draft.endsAt] : [draft.startTime, draft.endTime];
  if (!start || !end) errors.time = !start && !end ? '시작과 종료를 입력하세요' : !start ? '시작을 입력하세요' : '종료를 입력하세요';
  else if (draft.repeat === 'once') {
    if (Date.parse(end) <= Date.parse(start)) errors.time = '종료를 시작보다 늦게 정하세요';
    else if (Date.parse(end) <= now) errors.time = '이미 끝난 시간입니다. 종료를 지금 이후로 정하세요';
  } else if (start === end) errors.time = '종료를 시작과 다른 시각으로 정하세요';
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

