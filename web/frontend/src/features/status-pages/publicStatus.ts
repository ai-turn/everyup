import type { StatusTone } from '../../components/common/statusTone';
import type { PublicIncident, PublicMonitor, PublicMonitorStatus, PublicStatusPage } from '../../services/api/statusPages';

/** 넓은 화면은 90칸, 좁은 화면은 최근 45칸(목업 A안: 모바일에서 구조는 같고 띠만 줄어든다). */
export const BAR_DAYS = 90;
export const BAR_DAYS_NARROW = 45;

const STATUS: Record<PublicMonitorStatus, { tone: StatusTone; word: string }> = {
  up: { tone: 'healthy', word: '정상' },
  down: { tone: 'error', word: '장애' },
  // 점검 중은 장애가 아니라 대기다(점검 시간 §2.4).
  maintenance: { tone: 'idle', word: '점검 중' },
  pending: { tone: 'idle', word: '대기' },
  paused: { tone: 'idle', word: '대기' },
};

export const monitorStatus = (status: PublicMonitorStatus) => STATUS[status];

export const monitorsOf = (page: PublicStatusPage): PublicMonitor[] =>
  page.items.flatMap((item) => (item.monitor ? [item.monitor] : []));

/** YYYY-MM-DD in the page's zone. */
export function dateIn(timeZone: string, at: Date): string {
  return at.toLocaleDateString('sv-SE', { timeZone });
}

export interface DaySlot { date: string; uptime: number | null; maintenance: boolean }

/** 띠의 칸: 오래된 날부터 오늘까지 `count`칸. 기록 없는 날(또는 체크가 모두 점검 중인 날)은 uptime null. */
export function daySlots(days: PublicMonitor['days'], today: string, count = BAR_DAYS): DaySlot[] {
  const byDate = new Map(days.map((day) => [day.date, day]));
  // Walk calendar dates at UTC noon so DST never skips or repeats a date.
  const end = new Date(`${today}T12:00:00Z`);
  return Array.from({ length: count }, (_, index) => {
    const at = new Date(end);
    at.setUTCDate(end.getUTCDate() - (count - 1 - index));
    const date = at.toISOString().slice(0, 10);
    const day = byDate.get(date);
    return { date, uptime: day?.uptime ?? null, maintenance: Boolean(day?.maintenance) };
  });
}

/**
 * 앱의 90일 띠와 같은 기준(historyDays dayClass): 실패 없는 날(100%) 초록, 50% 이상 노랑, 그 밑 빨강.
 * 점검이 걸린 날은 점검 밖에서 실패하지 않았으면 빗금이다(실패가 점검보다 먼저).
 */
export function dayTone({ uptime, maintenance }: Pick<DaySlot, 'uptime' | 'maintenance'>): 'none' | 'ok' | 'partial' | 'down' | 'maintenance' {
  if (uptime !== null && uptime < 50) return 'down';
  if (uptime !== null && uptime < 100) return 'partial';
  if (maintenance) return 'maintenance';
  return uptime === null ? 'none' : 'ok';
}

/** 23분, 1시간 5분, 2일 3시간. 1분 미만은 1분이다. */
export function formatDuration(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes}분`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours}시간 ${minutes % 60}분` : `${hours}시간`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}일 ${hours % 24}시간` : `${days}일`;
}

/** 방금, 3분 전, 2시간 전, 4일 전. */
export function formatAgo(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}시간 전` : `${Math.floor(hours / 24)}일 전`;
}

export const formatClock = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleTimeString('ko-KR', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** 오늘이면 "오늘", 아니면 "11월 28일". */
export function formatDay(iso: string, timeZone: string, now: Date): string {
  const at = new Date(iso);
  if (dateIn(timeZone, at) === dateIn(timeZone, now)) return '오늘';
  return at.toLocaleDateString('ko-KR', { timeZone, month: 'long', day: 'numeric' });
}

export const formatPercent = (value: number) => `${(Math.floor(value * 100) / 100).toFixed(2)}%`;

export interface PageSummary {
  tone: StatusTone;
  title: string;
  sub: string;
  /** 요약 띠의 바탕: 장애는 붉은 띠, 대기는 회색 띠, 정상은 기본 면. */
  band: 'ok' | 'incident' | 'idle';
}

/** 점검 시각: 오늘이면 "오늘 02:00 ~ 04:00", 아니면 "12월 7일 03:00 ~ 03:30". 날을 넘기면 끝에도 날짜를 붙인다. */
export function formatWindow(startsAt: string, endsAt: string, timeZone: string, now: Date): string {
  const sameDay = dateIn(timeZone, new Date(startsAt)) === dateIn(timeZone, new Date(endsAt));
  const end = sameDay ? formatClock(endsAt, timeZone) : `${formatDay(endsAt, timeZone, now)} ${formatClock(endsAt, timeZone)}`;
  return `${formatDay(startsAt, timeZone, now)} ${formatClock(startsAt, timeZone)} ~ ${end}`;
}

/** 요약 띠 한 줄(목업 A안). 장애가 하나라도 있으면 장애, 그다음 점검 중, 정상 모니터가 하나라도 있으면 정상, 그 밖은 대기다. */
export function pageSummary(page: PublicStatusPage, now: Date): PageSummary {
  const monitors = monitorsOf(page);
  const down = monitors.filter((m) => m.status === 'down');
  if (down.length > 0) {
    const first = down[0];
    const since = first.downSince ? `, ${formatDuration(now.getTime() - new Date(first.downSince).getTime())}째` : '';
    const names = down.length === 1 ? `${first.name} 응답 없음${since}` : `${down.map((m) => m.name).join(', ')} 응답 없음`;
    return { tone: 'error', title: down.length === monitors.length ? '모든 시스템 장애' : '일부 시스템 장애', sub: names, band: 'incident' };
  }
  if (monitors.some((m) => m.status === 'maintenance')) {
    const names = monitors.filter((m) => m.status === 'maintenance').map((m) => m.name).join(', ');
    const window = page.maintenances.find((w) => w.ongoing);
    const when = window ? ` · ${formatClock(window.startsAt, page.timezone)} ~ ${formatClock(window.endsAt, page.timezone)} ${window.name}` : '';
    return { tone: 'idle', title: '점검 중', sub: `${names}${when}`, band: 'idle' };
  }
  if (monitors.length === 0) return { tone: 'idle', title: '공개한 모니터가 없습니다', sub: '관리자가 모니터를 고르면 여기에 보입니다.', band: 'idle' };
  const checked = page.lastCheckAt ? `, 마지막 확인 ${formatAgo(now.getTime() - new Date(page.lastCheckAt).getTime())}` : '';
  if (!monitors.some((m) => m.status === 'up')) return { tone: 'idle', title: '확인 대기 중', sub: `모니터 ${monitors.length}개${checked}`, band: 'idle' };
  return { tone: 'healthy', title: '모든 시스템 정상', sub: `모니터 ${monitors.length}개${checked}`, band: 'ok' };
}

/** 진행 중인 장애와 끝난 장애. 끝난 장애는 최근 것부터. */
export function splitIncidents(incidents: PublicIncident[]) {
  return {
    ongoing: incidents.filter((i) => !i.endedAt),
    resolved: incidents.filter((i) => i.endedAt),
  };
}
