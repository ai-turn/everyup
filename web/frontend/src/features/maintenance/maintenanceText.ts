import type { MaintenanceInput, MaintenanceWindow, MonitorMaintenance } from '../../services/api';
import { formatClock, formatDuration } from '../../utils/incidentFormat';
import { uptimeFigure } from '../uptime/monitorKind';

// 점검 시간의 문구(DESIGN.md §4.9). 목록·추가 창·띠 툴팁·모니터 상세가 같은 표기를 쓴다.
// 시각은 브라우저 시간대다. 매주 반복은 저장한 시간대의 HH:MM을 그대로 쓰고, 브라우저와 다르면 시간대를 덧붙인다.

export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;
/** 추가 창의 요일 버튼 순서(월요일부터). 값은 0 = 일요일. */
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const monthDay = (d: Date) => d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });

/** 회차의 시각: 같은 날이면 `02:00 ~ 04:00`, 날을 넘기면 끝에 날짜를 붙인다. withDate면 앞에도 날짜를 붙인다. */
export function rangeLabel(startsAt: string, endsAt: string, withDate = false): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const head = `${withDate ? `${monthDay(start)} ` : ''}${formatClock(start)}`;
  return `${head} ~ ${sameDay(start, end) ? '' : `${monthDay(end)} `}${formatClock(end)}`;
}

/** 지금 점검이 끝나는 때: `04:00까지`, 오늘이 아니면 `12월 25일 04:00까지`. */
export function untilLabel(endsAt: string, now = new Date()): string {
  const end = new Date(endsAt);
  return `${sameDay(now, end) ? '' : `${monthDay(end)} `}${formatClock(end)}까지`;
}

/** 점검 중 알림이 오는지. 점검 목록·모니터·서버가 같은 말을 쓴다. */
export const alertsLabel = (suppressAlerts: boolean) => suppressAlerts ? '알림 꺼짐' : '알림 보냄';

/** 요일 묶음: `일요일`, `월·수`, `매일`. */
function weekdayLabel(days: number[]): string {
  if (days.length === 7) return '매일';
  const ordered = WEEKDAY_ORDER.filter((day) => days.includes(day));
  return ordered.length === 1 ? `매주 ${WEEKDAYS[ordered[0]]}요일` : `매주 ${ordered.map((day) => WEEKDAYS[day]).join('·')}`;
}

/** 목록의 일정 칸 첫 줄. */
export function scheduleLabel(window: Pick<MaintenanceInput, 'repeat' | 'startsAt' | 'endsAt' | 'weekdays' | 'startTime' | 'endTime' | 'timezone'>): string {
  if (window.repeat === 'once') return window.startsAt && window.endsAt ? rangeLabel(window.startsAt, window.endsAt, true) : '';
  const zone = window.timezone && window.timezone !== browserTimezone() ? ` (${window.timezone})` : '';
  return `${weekdayLabel(window.weekdays)} ${window.startTime} ~ ${window.endTime}${zone}`;
}

/** 목록의 점검 칸 둘째 줄: 진행 중이면 남은 시간, 예정이면 다음 시각, 지났으면 끝난 날. */
export function stateLine(window: Pick<MaintenanceWindow, 'state' | 'occurrence'>, now = Date.now()): string {
  const o = window.occurrence;
  if (!o) return '';
  if (window.state === 'active') {
    // 1분이 안 남았을 때 `남은 시간 0분`은 이미 끝난 것으로 읽혔다.
    const left = Date.parse(o.endsAt) - now;
    return `진행 중, ${formatClock(o.startsAt)}부터 (${left < 60_000 ? '곧 끝남' : `남은 시간 ${formatDuration(Math.round(left / 60_000) * 60)}`})`;
  }
  if (window.state === 'upcoming') return `다음 ${monthDay(new Date(o.startsAt))} ${formatClock(o.startsAt)}`;
  return `${monthDay(new Date(o.endsAt))} 끝남`;
}

/** 삭제 확인의 첫 문장: 무엇이 없어지는가. 매주 점검은 앞으로의 반복도 함께 없어진다. */
export function deleteLead(window: Pick<MaintenanceWindow, 'state' | 'repeat' | 'weekdays'>): string {
  if (window.state === 'past') return '';
  if (window.repeat === 'once') return window.state === 'active' ? '진행 중인 점검이 지금 끝납니다. ' : '앞으로 예정된 점검이 모두 없어집니다. ';
  const all = `${weekdayLabel(window.weekdays)} 점검이 모두 없어집니다. `;
  return window.state === 'active' ? `진행 중인 점검이 지금 끝나고, ${all}이번 점검만 끝내려면 지금 끝내기를 쓰세요. ` : all;
}

/** `지금 끝내기`의 결과 알림. next는 이어지는 점검이다: 매주면 다음 회차가 있고, 한 번이면 끝난 그 점검이다. */
export function endedMessage(next: Pick<MaintenanceWindow, 'state' | 'occurrence'>): string {
  const start = next.state === 'upcoming' && next.occurrence?.startsAt;
  return start ? `점검을 끝냈습니다. 다음 점검은 ${monthDay(new Date(start))} ${formatClock(start)}에 시작합니다` : '점검을 끝냈습니다';
}

/** 목록의 대상 칸: 이름들(서버는 `(서버)`를 붙인다)과, 둘째 줄에 점검 중 꺼지는 알림(alerter/silence.go와 같은 범위). */
export function targetLines(window: Pick<MaintenanceWindow, 'targets' | 'suppressAlerts'>): [string, string] {
  if (window.targets.length === 0) return ['삭제된 대상', '대상을 다시 선택하거나 점검을 삭제하세요'];
  const names = window.targets.map((target) => target.kind === 'server' ? `${target.name} (서버)` : target.name).join(', ');
  if (!window.suppressAlerts) return [names, alertsLabel(false)];
  const servers = window.targets.filter((target) => target.kind === 'server').length;
  const monitors = window.targets.length - servers;
  const scope = [servers > 0 && '서버의 모든 알림', monitors > 0 && `모니터 ${monitors}개의 알림`].filter(Boolean).join(', ');
  return [names, `${scope} 끔`];
}

/** 추가 창의 `점검 중 알림 끄기` 설명: 고른 대상에서 꺼지는 알림. */
export function silenceScope({ serverIds, monitorIds }: Pick<MaintenanceInput, 'serverIds' | 'monitorIds'>): string {
  if (serverIds.length > 0 && monitorIds.length > 0) return '선택한 서버의 모든 알림과 선택한 업타임 모니터의 알림을 끕니다';
  if (serverIds.length > 0) return '선택한 서버의 업타임, 컨테이너, CPU·메모리·디스크, 로그, API 요청, 메트릭 알림을 모두 끕니다';
  if (monitorIds.length > 0) return '선택한 업타임 모니터의 알림만 끕니다';
  return '서버를 고르면 그 서버의 모든 알림을, 업타임 모니터를 고르면 그 모니터의 알림만 끕니다';
}

/** 추가 창의 시간 도움말: `Asia/Seoul, 2시간` 또는 매주면 `…, 30분. 다음 점검 12월 7일 03:00`. */
export function durationHelp(draft: Pick<MaintenanceInput, 'repeat' | 'startsAt' | 'endsAt' | 'weekdays' | 'startTime' | 'endTime' | 'timezone'>, now = new Date()): string {
  if (draft.repeat === 'once') {
    // 칸의 시각은 보는 사람의 시간대다. 저장된 시간대는 만든 사람의 것이라 쓰지 않는다.
    const zone = browserTimezone();
    if (!draft.startsAt || !draft.endsAt) return zone;
    const ms = Date.parse(draft.endsAt) - Date.parse(draft.startsAt);
    return ms > 0 ? `${zone}, ${formatDuration(ms / 1000)}` : zone;
  }
  // 한쪽이 비면 `''.split(':')`의 undefined가 NaN 검사를 지나 `NaN일`이 보였다.
  if (!draft.startTime || !draft.endTime) return draft.timezone;
  const [sh, sm] = draft.startTime.split(':').map(Number);
  const [eh, em] = draft.endTime.split(':').map(Number);
  if ([sh, sm, eh, em].some(Number.isNaN)) return draft.timezone;
  let minutes = eh * 60 + em - (sh * 60 + sm);
  // 시작과 종료가 같으면 저장할 수 없다(검증 오류). 그 전에 `1일`이라고 알리지 않는다.
  if (minutes === 0) return draft.timezone;
  if (minutes < 0) minutes += 24 * 60;
  const parts = [`${draft.timezone}, ${formatDuration(minutes * 60)}`];
  // 다음 시각은 브라우저 시간대일 때만 센다(다른 시간대의 달력 계산은 서버가 한다).
  if (draft.timezone === browserTimezone() && draft.weekdays.length > 0) {
    for (let offset = 0; offset <= 7; offset++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, sh, sm);
      if (draft.weekdays.includes(day.getDay()) && day.getTime() + minutes * 60_000 > now.getTime()) {
        // 날짜와 시각 사이는 줄바꿈 없는 공백이다(320px에서 `12월 9일 / 03:00`으로 갈렸다).
        parts.push(`다음 점검 ${monthDay(day)}\u00a0${formatClock(day)}`);
        break;
      }
    }
  }
  return parts.join('. ');
}

/** `<input type="datetime-local">` 값(브라우저 시간대)과 ISO 사이. */
export function toLocalInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fromLocalInput = (value: string) => value ? new Date(value).toISOString() : undefined;

/** 그날(브라우저 날짜 `YYYY-MM-DD`)에 걸린 점검 회차. 자정을 넘는 회차는 두 날에 모두 걸린다. */
export function runsOnDate(runs: MonitorMaintenance[], date: string): MonitorMaintenance[] {
  const start = new Date(`${date}T00:00:00`).getTime();
  const end = start + 86_400_000;
  return runs.filter((run) => Date.parse(run.startsAt) < end && Date.parse(run.endsAt) > start);
}

/**
 * 90일 띠의 점검일 툴팁(목업 §2.3). `점검 02:00 ~ 04:00, DB 엔진 업그레이드` 줄마다 회차 하나, 그 뒤에
 * 점검 밖의 체크(모두 성공이면 `그 밖의 시간 정상 288/288`)와 점검 중 실패(`점검 중 실패 4회는 업타임에 세지 않음`).
 */
export function maintenanceDayLines(runs: MonitorMaintenance[], day?: { checks?: number; success?: number; uptime?: number; maintenanceFailures?: number }): string[] {
  const lines = runs.map((run) => `점검 ${rangeLabel(run.startsAt, run.endsAt)}, ${run.name}`);
  if (day?.checks) {
    lines.push(day.success === day.checks ? `그 밖의 시간 정상 ${day.success}/${day.checks}` : `그 밖의 시간 업타임 ${uptimeFigure(day.uptime ?? 0)}%`);
  }
  if (day?.maintenanceFailures) lines.push(`점검 중 실패 ${day.maintenanceFailures}회는 업타임에 세지 않음`);
  return lines;
}
