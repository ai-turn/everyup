import type { MaintenanceInput, MaintenanceWindow } from '../../services/api';
import { browserTimezone } from './maintenanceText';

// 점검 추가 창의 처음 값과 검증, 목록의 탭 나누기. 화면 없이 시험할 수 있게 컴포넌트 밖에 둔다.

/** 다음 정각부터 durationMs 동안. 새 점검과 `다시 만들기`의 기본 시각이다. */
function nextHour(durationMs = 3_600_000): Pick<MaintenanceInput, 'startsAt' | 'endsAt'> {
  const start = new Date();
  start.setHours(start.getHours() + 1, 0, 0, 0);
  return { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + durationMs).toISOString() };
}

/** 추가 창의 처음 값. copyFrom이면 같은 조건으로 다시 만든다(지난 점검은 수정할 수 없다). */
export function draftOf(window?: MaintenanceWindow, copy = false): MaintenanceInput {
  if (!window) {
    return { name: '', serverIds: [], monitorIds: [], repeat: 'once', ...nextHour(), weekdays: [], startTime: '03:00', endTime: '04:00',
      timezone: browserTimezone(), suppressAlerts: true, showOnStatusPage: true };
  }
  const draft: MaintenanceInput = {
    name: window.name, serverIds: window.serverIds, monitorIds: window.monitorIds, repeat: window.repeat,
    startsAt: window.startsAt, endsAt: window.endsAt, weekdays: window.weekdays,
    startTime: window.startTime ?? '03:00', endTime: window.endTime ?? '04:00',
    timezone: window.timezone, suppressAlerts: window.suppressAlerts, showOnStatusPage: window.showOnStatusPage,
  };
  if (copy && window.repeat === 'once' && window.startsAt && window.endsAt) {
    Object.assign(draft, nextHour(Date.parse(window.endsAt) - Date.parse(window.startsAt)));
  }
  return draft;
}

export type DraftErrors = Partial<Record<'name' | 'targets' | 'time' | 'weekdays', string>>;

export function validateDraft(draft: MaintenanceInput, now = Date.now()): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = '이름을 입력하세요.';
  if (draft.serverIds.length + draft.monitorIds.length === 0) errors.targets = '대상을 하나 이상 고르세요.';
  if (draft.repeat === 'once') {
    if (!draft.startsAt || !draft.endsAt) errors.time = '시작과 종료를 입력하세요.';
    else if (Date.parse(draft.endsAt) <= Date.parse(draft.startsAt)) errors.time = '종료는 시작보다 늦어야 합니다.';
    else if (Date.parse(draft.endsAt) <= now) errors.time = '이미 끝난 시간입니다. 종료를 지금 이후로 정하세요.';
  } else {
    if (draft.weekdays.length === 0) errors.weekdays = '요일을 하나 이상 고르세요.';
    if (!draft.startTime || !draft.endTime) errors.time = '시작과 종료를 입력하세요.';
    else if (draft.startTime === draft.endTime) errors.time = '시작과 종료가 같습니다.';
  }
  return errors;
}

export type MaintenanceTab = 'upcoming' | 'active' | 'past';
export const PAST_DAYS = 30;

/** 탭마다의 점검. 지난 점검은 끝난 지 30일 안의 것만 보인다(그보다 오래된 것도 업타임 띠와 장애 이력에는 남는다). */
export function maintenanceTabs(windows: MaintenanceWindow[], now = Date.now()): Record<MaintenanceTab, MaintenanceWindow[]> {
  const soonest = (a: MaintenanceWindow, b: MaintenanceWindow) => Date.parse(a.occurrence?.startsAt ?? '') - Date.parse(b.occurrence?.startsAt ?? '');
  return {
    upcoming: windows.filter((w) => w.state === 'upcoming').sort(soonest),
    active: windows.filter((w) => w.state === 'active').sort(soonest),
    past: windows.filter((w) => w.state === 'past' && w.occurrence && now - Date.parse(w.occurrence.endsAt) <= PAST_DAYS * 86_400_000)
      .sort((a, b) => soonest(b, a)),
  };
}

