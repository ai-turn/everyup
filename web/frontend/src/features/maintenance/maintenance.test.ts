import { describe, expect, it } from 'vitest';
import type { MaintenanceInput, MaintenanceWindow, MonitorMaintenance } from '../../services/api';
import { slotKind } from '../uptime/uptimeBuckets';
import { draftOf, maintenanceTabs, validateDraft } from './maintenanceDraft';
import { browserTimezone, durationHelp, maintenanceDayLines, rangeLabel, runsOnDate, scheduleLabel, silenceScope, stateLine, targetLines, untilLabel } from './maintenanceText';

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
    expect(stateLine({ state: 'upcoming', occurrence: { startsAt: local(2026, 12, 7, 3), endsAt: local(2026, 12, 7, 3, 30) } }, now)).toBe('다음 12월 7일 03:00');
  });

  it('names targets and says which alerts are off, whether or not the server has monitors', () => {
    const monitors = [{ kind: 'monitor' as const, id: 'a', name: '결제 API' }, { kind: 'monitor' as const, id: 'b', name: '알림 서버' }];
    const server = { kind: 'server' as const, id: 's', name: 'web-01', monitorCount: 0 };
    expect(targetLines({ targets: monitors, suppressAlerts: true })).toEqual(['결제 API, 알림 서버', '모니터 2개의 알림 끔']);
    expect(targetLines({ targets: [server], suppressAlerts: true })).toEqual(['web-01 (서버)', '서버의 모든 알림 끔']);
    expect(targetLines({ targets: [server, monitors[0]], suppressAlerts: true })).toEqual(['web-01 (서버), 결제 API', '서버의 모든 알림, 모니터 1개의 알림 끔']);
    expect(targetLines({ targets: [server], suppressAlerts: false })).toEqual(['web-01 (서버)', '알림 보냄']);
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
  });

  it('puts a run that crosses midnight on both days, and writes the bar tooltip', () => {
    const late = run(local(2026, 11, 29, 23, 30), local(2026, 11, 30, 0, 30), '주간 재시작');
    expect(runsOnDate([late], '2026-11-29')).toHaveLength(1);
    expect(runsOnDate([late], '2026-11-30')).toHaveLength(1);
    expect(runsOnDate([late], '2026-12-01')).toHaveLength(0);
    const day = run(local(2026, 11, 30, 2), local(2026, 11, 30, 4));
    expect(maintenanceDayLines([day], { checks: 288, success: 288 })).toEqual(['점검 02:00 ~ 04:00, DB 엔진 업그레이드', '그 밖의 시간 정상 288/288']);
    expect(maintenanceDayLines([day], { checks: 1440, success: 1439, uptime: 1439 / 1440 * 100 })[1]).toBe('그 밖의 시간 업타임 99.93%');
    expect(maintenanceDayLines([day], { maintenanceFailures: 4 })).toEqual(['점검 02:00 ~ 04:00, DB 엔진 업그레이드', '점검 중 실패 4회는 업타임에 세지 않음']);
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
    expect(validateDraft({ ...base, startsAt: local(2026, 12, 2, 4), endsAt: local(2026, 12, 2, 2) }, now).time).toBeDefined();
    expect(validateDraft({ ...base, startsAt: local(2026, 12, 2, 2), endsAt: local(2026, 12, 2, 4) }, now).time).toMatch(/이미 끝난/);
    expect(validateDraft({ ...base, repeat: 'weekly', weekdays: [], startTime: '03:00', endTime: '03:00' }, now)).toEqual({ weekdays: expect.any(String), time: expect.any(String) });
    expect(validateDraft({ ...base, repeat: 'weekly', weekdays: [0], startTime: '23:00', endTime: '01:00' }, now)).toEqual({});
    // 빈 칸만 짚고, 마침표 없이 할 일을 말한다.
    expect(validateDraft({ ...base, repeat: 'weekly', weekdays: [0], startTime: '03:00', endTime: '' }, now).time).toBe('종료를 입력하세요');
    expect(validateDraft({ ...base, startsAt: undefined }, now).time).toBe('시작을 입력하세요');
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
