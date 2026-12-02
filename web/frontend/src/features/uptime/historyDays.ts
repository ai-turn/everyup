// 업타임 상세의 90일 띠(UptimeOverview). 날짜 칸, 칸의 색, 머리글의 개수를 화면 없이 계산한다(historyDays.test.ts).

export const HISTORY_DAYS = 90;

export interface UptimeOverviewDay {
  date: string;
  /** 점검 중 체크를 뺀 업타임. 그날 체크가 모두 점검 중이었으면 없다. */
  uptime?: number;
  detail?: string;
  /** 그날 점검이 걸렸으면 툴팁 줄(maintenanceDayLines). 남은 체크에 실패가 없으면 칸이 점검 빗금이다. */
  maintenance?: string[];
}

/**
 * 칸의 색. 점검 밖에서 한 번이라도 실패한 날은 초록이 아니다: 백엔드 일별 status(`partial` = 100% 미만)와
 * 서버 개요의 띠가 같은 기준이고, 머리글의 `일부 실패 N일`도 이 개수다. 실패가 점검보다 먼저다(목업 §2.3).
 */
export function dayClass(day: UptimeOverviewDay | null): string {
  if (day === null) return 'bg-surface-hover';
  if (day.uptime !== undefined && day.uptime < 50) return 'bg-crit';
  if (day.uptime !== undefined && day.uptime < 100) return 'bg-attn';
  return day.maintenance ? 'bg-maintenance' : 'bg-ok';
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

/** 띠 머리글의 개수. 칸의 색과 같은 기준이다. */
export function historySummary(slots: { day: UptimeOverviewDay | null }[]) {
  const classes = slots.map(({ day }) => dayClass(day));
  return {
    partialDays: classes.filter((name) => name === 'bg-attn').length,
    downDays: classes.filter((name) => name === 'bg-crit').length,
    maintenanceDays: classes.filter((name) => name === 'bg-maintenance').length,
    recordedDays: slots.filter(({ day }) => day !== null).length,
  };
}
