// 업타임 띠의 칸 문법(24시간 띠 UptimeStrip, 90일 띠 UptimeOverview, 최근 체크 막대)과 90일 띠의 날짜 칸·머리글 개수를
// 화면 없이 계산한다(historyDays.test.ts).
import type { SlotKind } from './uptimeBuckets';

export const HISTORY_DAYS = 90;

/**
 * 칸의 높이와 색. 색만으로 말하지 않도록 높이가 결과를 한 번 더 말한다(아래 정렬): 실패 > 일부 실패 > 정상·점검 > 기록 없음.
 * 높이는 띠 높이에 대한 비율이라 14px 띠(목록)와 28px 띠(상세)가 같은 문법이다: 14px에서 14 > 11 > 8 > 2px.
 * 기록 없음은 2px 바닥선이다. uptime-no-data는 라이트 바탕과 거의 같아서 대기·모름 채움(wait, 바탕 위 3:1)을 쓴다.
 */
export const SLOT_CLASS: Record<SlotKind, string> = {
  none: 'h-0.5 bg-wait', ok: 'h-4/7 bg-uptime-ok', partial: 'h-11/14 bg-attn', fail: 'h-full bg-uptime-fail', maintenance: 'h-4/7 bg-maintenance',
};

/** 90일 띠 머리글과 툴팁이 칸을 부르는 이름. `fail`은 업타임 50% 미만인 날이라 "절반 이상 실패"다(전체 실패가 아니다, DESIGN §2.7). */
export const DAY_KIND_LABEL: Record<SlotKind, string> = {
  ok: '정상', partial: '일부 실패', fail: '절반 이상 실패', maintenance: '점검', none: '기록 없음',
};

export interface UptimeOverviewDay {
  date: string;
  /** 점검 중 체크를 뺀 업타임. 그날 체크가 모두 점검 중이었으면 없다. */
  uptime?: number;
  detail?: string;
  /** 그날 점검이 걸렸으면 툴팁 줄(maintenanceDayLines). 남은 체크에 실패가 없으면 칸이 점검 빗금이다. */
  maintenance?: string[];
}

/**
 * 날의 칸 종류. 점검 밖에서 한 번이라도 실패한 날은 정상이 아니다: 백엔드 일별 status(`partial` = 100% 미만)와
 * 서버 개요의 띠가 같은 기준이고, 머리글의 `일부 실패 N일`도 이 개수다. 업타임 50% 미만은 `fail`(가장 높은 빨강)이다.
 * 실패가 점검보다 먼저다(목업 §2.3).
 */
export function dayKind(day: UptimeOverviewDay | null): SlotKind {
  if (day === null) return 'none';
  if (day.uptime !== undefined && day.uptime < 50) return 'fail';
  if (day.uptime !== undefined && day.uptime < 100) return 'partial';
  return day.maintenance ? 'maintenance' : 'ok';
}

/**
 * 오늘을 마지막 칸으로 하는 90일의 날짜 칸. 날짜는 브라우저 시간대의 달력 날짜(YYYY-MM-DD)라, 서머타임이 바뀌는 날에도 하루가 한 칸이다.
 * 기록이 없는 날도 자기 날짜를 갖는다(`기록 없음`이라고 말할 수 있게).
 */
export function historySlots(days: UptimeOverviewDay[], now = new Date()): { date: string; day: UptimeOverviewDay | null }[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const byDate = new Map(days.map((day) => [day.date, day]));
  return Array.from({ length: HISTORY_DAYS }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (HISTORY_DAYS - 1 - index));
    const key = date.toLocaleDateString('sv-SE');
    return { date: key, day: byDate.get(key) ?? null };
  });
}

/** 띠 머리글의 개수. 칸의 종류와 같은 기준이다. */
export function historySummary(slots: { day: UptimeOverviewDay | null }[]) {
  const kinds = slots.map(({ day }) => dayKind(day));
  return {
    partialDays: kinds.filter((kind) => kind === 'partial').length,
    downDays: kinds.filter((kind) => kind === 'fail').length,
    maintenanceDays: kinds.filter((kind) => kind === 'maintenance').length,
    recordedDays: slots.filter(({ day }) => day !== null).length,
    /** 지난 날이 모두 찼다. 오늘은 첫 체크 전이라 비어 있을 수 있다(하루에 한 번 신호를 보내는 모니터, 자정 직후). */
    complete: slots.slice(0, -1).every(({ day }) => day !== null),
  };
}
