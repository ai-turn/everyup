import { describe, expect, it } from 'vitest';
import type { MaintenanceInput, MaintenanceWindow, MonitorMaintenance } from '../../services/api';
import { slotKind } from '../uptime/uptimeBuckets';
import { draftOf, maintenanceTabs, moveStart, runLength, validateDraft, withoutIncluded } from './maintenanceDraft';
import { browserTimezone, deleteLead, durationHelp, endedMessage, maintenanceDayLines, rangeLabel, runsOnDate, scheduleLabel, silenceScope, stateLine, targetLines, untilLabel } from './maintenanceText';

// 시각은 모두 브라우저(실행 환경) 시간대의 달력으로 만든다. CI(UTC)와 로컬(KST)에서 같은 결과가 나온다.
const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).toISOString();

const run = (startsAt: string, endsAt: string, name = 'DB 엔진 업그레이드'): MonitorMaintenance =>
  ({ windowId: 'w', name, startsAt, endsAt, active: false, checks: 0, failures: 0 });

describe('maintenance text', () => {
  it('adds the end date only when a run crosses midnight', () => {
    expect(rangeLabel(local(2026, 12, 2, 2), local(2026, 12, 2, 4))).toBe('02:00 ~ 04:00');
    expect(rangeLabel(local(2026, 12, 2, 2), local(2026, 12, 2, 4), true)).toBe('12월 2일 02:00 ~ 04:00');
    expect(rangeLabel(local(2026, 12, 2, 23), local(2026, 12, 3, 1))).toBe('23:00 ~ 12월 3일 01:00');
  });

  it('says when a run ends, with the date unless it ends today', () => {
    const now = new Date(2026, 11, 2, 23);
    expect(untilLabel(local(2026, 12, 2, 23, 30), now)).toBe('23:30까지');
    expect(untilLabel(local(2026, 12, 3, 1), now)).toBe('12월 3일 01:00까지');
  });

  it('labels weekly schedules by weekday, Monday first', () => {
    const weekly = { repeat: 'weekly' as const, weekdays: [0], startTime: '03:00', endTime: '03:30', timezone: browserTimezone() };
    expect(scheduleLabel(weekly)).toBe('매주 일요일 03:00 ~ 03:30');
    expect(scheduleLabel({ ...weekly, weekdays: [3, 1] })).toBe('매주 월·수 03:00 ~ 03:30');
    expect(scheduleLabel({ ...weekly, weekdays: [0, 1, 2, 3, 4, 5, 6] })).toBe('매일 03:00 ~ 03:30');
    expect(scheduleLabel({ ...weekly, timezone: 'Pacific/Chatham' === browserTimezone() ? 'UTC' : 'Pacific/Chatham' })).toMatch(/\(.+\)$/);
  });

  it('says how long an ongoing window has left and when an upcoming one starts', () => {
    const now = Date.parse(local(2026, 12, 2, 2, 48));
    const occurrence = { startsAt: local(2026, 12, 2, 2), endsAt: local(2026, 12, 2, 4) };
    expect(stateLine({ state: 'active', occurrence }, now)).toBe('진행 중, 02:00부터 (남은 시간 1시간 12분)');
    expect(stateLine({ state: 'active', occurrence }, Date.parse(occurrence.endsAt) - 30_000)).toBe('진행 중, 02:00부터 (곧 끝남)');
    expect(stateLine({ state: 'upcoming', occurrence: { startsAt: local(2026, 12, 7, 3), endsAt: local(2026, 12, 7, 3, 30) } }, now)).toBe('12월 7일 03:00 시작');
  });

  it('says that deleting a weekly window ends every run, and what comes after ending one', () => {
    const weekly = { repeat: 'weekly' as const, weekdays: [0] };
    expect(deleteLead({ ...weekly, state: 'upcoming' })).toBe('앞으로의 반복 일정도 모두 삭제됩니다. ');
    expect(deleteLead({ ...weekly, state: 'active' })).toBe("진행 중인 점검이 바로 끝나고 앞으로의 반복 일정도 모두 삭제됩니다. 이번 점검만 끝내려면 더보기에서 '지금 끝내기'를 선택하세요. ");
    expect(deleteLead({ repeat: 'once', weekdays: [], state: 'active' })).toBe('진행 중인 점검이 지금 끝납니다. ');
    expect(deleteLead({ ...weekly, state: 'past' })).toBe('');
    const occurrence = { startsAt: local(2026, 12, 27, 2), endsAt: local(2026, 12, 27, 4) };
    expect(endedMessage({ state: 'upcoming', occurrence })).toBe('점검을 끝냈습니다. 다음 점검은 12월 27일 02:00에 시작합니다.');
    expect(endedMessage({ state: 'past', occurrence })).toBe('점검을 끝냈습니다');
  });

  it('names targets and says which alerts are off, whether or not the server has monitors', () => {
    const monitors = [{ kind: 'monitor' as const, id: 'a', name: '결제 API' }, { kind: 'monitor' as const, id: 'b', name: '알림 서버' }];
    const server = { kind: 'server' as const, id: 's', name: 'web-01', monitorCount: 0 };
    expect(targetLines({ targets: monitors, suppressAlerts: true })).toEqual(['결제 API, 알림 서버', '모니터 2개의 알림 끔']);
    expect(targetLines({ targets: [server], suppressAlerts: true })).toEqual(['web-01 (서버)', '서버의 모든 알림 끔']);
    expect(targetLines({ targets: [server, monitors[0]], suppressAlerts: true })).toEqual(['web-01 (서버), 결제 API', '서버의 모든 알림, 모니터 1개의 알림 끔']);
    expect(targetLines({ targets: [server], suppressAlerts: false })).toEqual(['web-01 (서버)', '알림 켜짐']);
  });

  it('spells out the alerts a server silences in the dialog', () => {
    for (const kind of ['업타임', '컨테이너', 'CPU·메모리·디스크', '로그', 'API 요청', '메트릭']) expect(silenceScope({ serverIds: ['s'], monitorIds: [] })).toContain(kind);
    expect(silenceScope({ serverIds: [], monitorIds: ['m'] })).toBe('선택한 업타임 모니터의 알림만 끕니다');
    expect(silenceScope({ serverIds: ['s'], monitorIds: ['m'] })).toMatch(/서버의 모든 알림과/);
  });

  it('gives the dialog help with the next weekly run', () => {
    const tz = browserTimezone();
    // 2026-12-01 is a Tuesday; the next Sunday is 12-06.
    const help = durationHelp({ repeat: 'weekly', weekdays: [0], startTime: '03:00', endTime: '03:30', timezone: tz }, new Date(2026, 11, 1, 12));
    expect(help).toBe(`${tz}, 30분. 다음 점검 12월 6일\u00a003:00`);
    // 시작=종료는 저장할 수 없으니 `1일`이라 하지 않고, 빈 시각은 `NaN`을 만들지 않는다.
    expect(durationHelp({ repeat: 'weekly', weekdays: [0], startTime: '03:00', endTime: '03:00', timezone: tz })).toBe(tz);
    expect(durationHelp({ repeat: 'weekly', weekdays: [0], startTime: '03:00', endTime: '', timezone: tz })).toBe(tz);
    expect(durationHelp({ repeat: 'once', startsAt: local(2026, 12, 2, 2), endsAt: local(2026, 12, 2, 4), weekdays: [], timezone: tz })).toBe(`${tz}, 2시간`);
    expect(durationHelp({ repeat: 'once', startsAt: local(2026, 12, 2, 2), endsAt: local(2026, 12, 3, 4), weekdays: [], timezone: tz })).toBe(`${tz}, 1일 2시간`);
    // 한 번 점검의 칸은 보는 사람의 시간이다. 만든 사람의 시간대를 적지 않는다.
    expect(durationHelp({ repeat: 'once', startsAt: local(2026, 12, 2, 2), endsAt: local(2026, 12, 2, 4), weekdays: [], timezone: 'Pacific/Chatham' })).toBe(`${tz}, 2시간`);
  });

  it('puts a run that crosses midnight on both days, and writes the bar tooltip', () => {
    const late = run(local(2026, 11, 29, 23, 30), local(2026, 11, 30, 0, 30), '주간 재시작');
    expect(runsOnDate([late], '2026-11-29')).toHaveLength(1);
    expect(runsOnDate([late], '2026-11-30')).toHaveLength(1);
    expect(runsOnDate([late], '2026-12-01')).toHaveLength(0);
    const day = run(local(2026, 11, 30, 2), local(2026, 11, 30, 4));
    expect(maintenanceDayLines([day], { checks: 288, success: 288 })).toEqual(['점검 02:00 ~ 04:00, DB 엔진 업그레이드', '그 밖의 시간 정상 288/288']);
    expect(maintenanceDayLines([day], { checks: 1440, success: 1439, uptime: 1439 / 1440 * 100 })[1]).toBe('그 밖의 시간 업타임 99.93%');
    expect(maintenanceDayLines([day], { maintenanceFailures: 4 })).toEqual(['점검 02:00 ~ 04:00, DB 엔진 업그레이드', '점검 중 실패 4회는 업타임 계산에서 제외']);
  });
});

describe('maintenance draft', () => {
  const base: MaintenanceInput = { ...draftOf(), name: '점검', monitorIds: ['m'] };

  it('starts with alerts off, from the next full hour', () => {
    const draft = draftOf();
    expect(draft.suppressAlerts).toBe(true);
    expect(new Date(draft.startsAt!).getMinutes()).toBe(0);
    expect(Date.parse(draft.endsAt!) - Date.parse(draft.startsAt!)).toBe(3_600_000);
  });

  it('rejects what the server would', () => {
    const now = Date.parse(local(2026, 12, 2, 12));
    expect(validateDraft({ ...base, name: ' ', monitorIds: [] })).toEqual({ name: expect.any(String), targets: expect.any(String) });
    expect(validateDraft({ ...base, startsAt: local(2026, 12, 2, 4), endsAt: local(2026, 12, 2, 2) }, now)).toEqual({ end: expect.any(String) });
    expect(validateDraft({ ...base, startsAt: local(2026, 12, 2, 2), endsAt: local(2026, 12, 2, 4) }, now).end).toMatch(/이미 지난/);
    expect(validateDraft({ ...base, repeat: 'weekly', weekdays: [], startTime: '03:00', endTime: '03:00' }, now)).toEqual({ weekdays: expect.any(String), end: expect.any(String) });
    expect(validateDraft({ ...base, repeat: 'weekly', weekdays: [0], startTime: '23:00', endTime: '01:00' }, now)).toEqual({});
    // 고칠 칸 하나만 짚고, 마침표 없이 할 일을 말한다.
    expect(validateDraft({ ...base, repeat: 'weekly', weekdays: [0], startTime: '03:00', endTime: '' }, now)).toEqual({ end: '종료 시각을 입력하세요' });
    expect(validateDraft({ ...base, startsAt: undefined }, now)).toEqual({ start: '시작 시각을 입력하세요' });
    expect(validateDraft({ ...base, startsAt: undefined, endsAt: undefined }, now)).toEqual({ start: '시작 시각과 종료 시각을 입력하세요' });
  });

  it('moves the end with the start and keeps the length', () => {
    const once = { ...base, startsAt: local(2026, 12, 2, 23), endsAt: local(2026, 12, 3, 1) };
    expect(moveStart('once', local(2026, 12, 9, 2), runLength(once))).toEqual({ startsAt: local(2026, 12, 9, 2), endsAt: local(2026, 12, 9, 4) });
    // 지우는 중이거나 길이를 모르면 종료는 그대로다.
    expect(moveStart('once', undefined, runLength(once))).toEqual({ startsAt: undefined });
    expect(runLength({ ...once, endsAt: once.startsAt })).toBeUndefined();
    const weekly = { ...base, repeat: 'weekly' as const, startTime: '23:30', endTime: '00:15' };
    expect(moveStart('weekly', '02:05', runLength(weekly))).toEqual({ startTime: '02:05', endTime: '02:50' });
    expect(moveStart('weekly', '23:50', runLength(weekly))).toEqual({ startTime: '23:50', endTime: '00:35' });
    expect(moveStart('weekly', '02:05', runLength({ ...weekly, endTime: '' }))).toEqual({ startTime: '02:05' });
  });

  it('leaves out monitors of a chosen server', () => {
    const monitors = [{ id: 'in', serverId: 's' }, { id: 'out', serverId: 'other' }];
    expect(withoutIncluded({ ...base, serverIds: ['s'], monitorIds: ['in', 'out'] }, monitors).monitorIds).toEqual(['out']);
    expect(withoutIncluded({ ...base, monitorIds: ['in', 'out'] }, monitors).monitorIds).toEqual(['in', 'out']);
  });

  it('does not put the bounds of a weekly window in the date fields', () => {
    const weekly = { ...base, repeat: 'weekly', weekdays: [0], startsAt: local(2026, 1, 1), endsAt: local(2026, 2, 1) } as MaintenanceWindow;
    expect(Date.parse(draftOf(weekly).startsAt!)).toBeGreaterThan(Date.now());
  });

  it('drops targets deleted since the window was saved', () => {
    const saved = { ...base, id: 'w', createdAt: '', updatedAt: '', state: 'upcoming', targets: [], monitorCount: 0,
      serverIds: ['gone-s', 's'], monitorIds: ['gone-m'] } as MaintenanceWindow;
    const draft = draftOf(saved, false, { serverIds: new Set(['s']), monitorIds: new Set() });
    expect([draft.serverIds, draft.monitorIds]).toEqual([['s'], []]);
    // 목록을 받지 못했으면 거르지 않는다(지우면 저장할 때 대상이 빠진다).
    expect(draftOf(saved).serverIds).toEqual(['gone-s', 's']);
  });

  it('re-creates a past window with the same length from the next hour', () => {
    const past = { ...base, id: 'p', createdAt: '', updatedAt: '', state: 'past', targets: [], monitorCount: 1,
      startsAt: local(2026, 11, 1, 2), endsAt: local(2026, 11, 1, 2, 30) } as MaintenanceWindow;
    const copy = draftOf(past, true);
    expect(Date.parse(copy.endsAt!) - Date.parse(copy.startsAt!)).toBe(30 * 60_000);
    expect(Date.parse(copy.startsAt!)).toBeGreaterThan(Date.now());
  });

  it('splits the list into tabs and keeps only 30 days of past windows', () => {
    const now = Date.parse(local(2026, 12, 2, 12));
    const w = (id: string, state: MaintenanceWindow['state'], endsAt: string) =>
      ({ id, state, occurrence: { startsAt: endsAt, endsAt } }) as MaintenanceWindow;
    const tabs = maintenanceTabs([w('u', 'upcoming', local(2026, 12, 9)), w('a', 'active', local(2026, 12, 2, 13)), w('p', 'past', local(2026, 11, 20)), w('old', 'past', local(2026, 10, 1))], now);
    expect([tabs.current, tabs.past].map((list) => list.map(({ id }) => id))).toEqual([['a', 'u'], ['p']]);
  });
});

describe('slotKind', () => {
  it('lets failures outside maintenance win over the stripes', () => {
    expect(slotKind({ total: 0, pct: 0, maintenance: 3 })).toBe('maintenance');
    expect(slotKind({ total: 2, pct: 100, maintenance: 1 })).toBe('maintenance');
    expect(slotKind({ total: 2, pct: 50, maintenance: 1 })).toBe('partial');
    expect(slotKind({ total: 2, pct: 0, maintenance: 1 })).toBe('fail');
    expect(slotKind({ total: 0, pct: 0 })).toBe('none');
    expect(slotKind({ total: 3, pct: 100 })).toBe('ok');
  });
});
