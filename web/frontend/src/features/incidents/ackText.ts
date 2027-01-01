import type { StatusTone } from '../../components/common';
import type { Acknowledgement, IncidentEvent, IncidentView, RepeatState } from '../../services/api';
import { formatClock, formatDateTime, formatDuration, formatIncidentTime } from '../../utils/incidentFormat';

/**
 * 이름 뒤의 주격 조사. "김민준" → "이", "박지호" → "가". 영문은 한국어로 읽는 끝소리로 고른다
 * ("admin" → "이", "ci-deploy" → "가").
 */
export function subjectParticle(name: string): '이' | '가' {
  return endsWithVowel(name) ? '가' : '이';
}

/** 목적격 조사(`모니터를`, `장애 이력을`). 받침은 subjectParticle과 같은 규칙으로 본다. */
export function objectParticle(name: string): '을' | '를' {
  return endsWithVowel(name) ? '를' : '을';
}

/** 보조사(`로그는`, `메트릭은`). */
export function topicParticle(name: string): '은' | '는' {
  return endsWithVowel(name) ? '는' : '은';
}

function endsWithVowel(name: string): boolean {
  const last = [...name].pop() ?? '';
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 === 0;
  if (/[0-9]/.test(last)) return '2459'.includes(last);
  return /[aeiouyw]/i.test(last);
}

/** 오늘이면 시:분, 아니면 `어제`나 날짜와 시:분. 확인한 시각은 짧게 한 번 보인다. */
const ackTime = (at: string) => {
  const day = formatIncidentTime(at);
  const clock = formatClock(at);
  return day.endsWith(clock) ? day : `${day} ${clock}`;
};

/** "김민준이 12:41에 확인 처리" */
export function ackLabel(ack: Acknowledgement): string {
  return `${ack.by}${subjectParticle(ack.by)} ${ackTime(ack.at)}에 확인 처리`;
}

/**
 * 장애·규칙 위반의 상태(DESIGN.md §4.13): 업타임 장애와 심각 규칙은 `장애`(펄스), 경고 규칙은 `확인 필요`, 복구됐으면 `복구됨`.
 * 같은 서버가 차트와 개요에서 `확인 필요`인데 이 화면만 빨간 `장애`였다(2026-12-20). 심각도를 모르면(옛 서버) 장애로 본다.
 */
export function incidentTone(incident: { resolvedAt?: string; severity?: string; active?: boolean }): { tone: StatusTone; label: string; pulse: boolean } {
  if (incident.resolvedAt || incident.active === false) return { tone: 'healthy', label: '복구됨', pulse: false };
  return incident.severity === 'warning' || incident.severity === 'info'
    ? { tone: 'warn', label: '확인 필요', pulse: false }
    : { tone: 'error', label: '장애', pulse: true };
}

const BREACH_METRIC: Record<string, string> = { cpu: 'CPU', memory: '메모리', disk: '디스크' };

/** 자원 규칙 위반의 차트 띠 이름표: 한 화면의 차트 넷에 같은 띠가 서므로 무엇이 넘었는지 말한다. 지표를 모르면(옛 서버) `기준 초과`다. */
export const breachLabel = (metric?: string) => metric === 'no_report' ? '수신 끊김' : metric === 'disk_forecast' ? '디스크가 곧 가득 참' : metric === 'db_attention' ? '확인 필요' : [BREACH_METRIC[metric ?? ''], '기준 초과'].filter(Boolean).join(' ');

/** 진행 중인 것의 경과: `6분째`(모니터 상세·장애 화면·알림 규칙 표의 발동 칸이 같은 말이다). */
export function elapsedSince(startedAt: string, now = Date.now()): string {
  return `${formatDuration(Math.max(0, Math.round((now - Date.parse(startedAt)) / 1000)))}째`;
}

/**
 * 알림 링크 화면(`/incidents/:id`)의 상태 줄 사실들. 상태 바로 뒤에 경과(`6분째`, 복구됐으면 `지속 1시간`), 그 뒤 시작과 규칙이다.
 * 시각은 다른 화면처럼 오늘이면 시:분, 그 전이면 날짜를 붙인다.
 */
export function incidentFacts(incident: Pick<IncidentView, 'startedAt' | 'resolvedAt' | 'rule'>, now = Date.now()): { elapsed: string; start: string; rule?: string } {
  const end = incident.resolvedAt ? Date.parse(incident.resolvedAt) : now;
  const seconds = Math.max(0, Math.round((end - Date.parse(incident.startedAt)) / 1000));
  return {
    elapsed: incident.resolvedAt ? `지속 ${formatDuration(seconds)}` : elapsedSince(incident.startedAt, now),
    start: `시작 ${ackTime(incident.startedAt)}`,
    ...(incident.rule ? { rule: `규칙 ${incident.rule}` } : {}),
  };
}

/** 장애 이력 행의 둘째 줄: "12:41, 알림 링크" */
export function ackDetail(ack: Acknowledgement): string {
  return `${ackTime(ack.at)}, ${ack.source === 'link' ? '알림 링크' : 'EveryUp 화면'}`;
}

/** 규칙 폼의 접힌 줄과 규칙 목록: "확인 처리할 때까지 10분마다, 최대 6회" / "끔" */
export function repeatSummary(intervalSec = 0, max = 0): string {
  if (intervalSec <= 0) return '끔';
  return `확인 처리할 때까지 ${formatDuration(intervalSec, { exact: true })}마다, ${max > 0 ? `최대 ${max}회` : '횟수 제한 없음'}`;
}

const STOPPED: Record<NonNullable<RepeatState['stopped']>, string> = {
  acked: '확인 처리로 중지', max: '최대 횟수 도달', maintenance: '점검 시작으로 중지', off: '반복 꺼짐',
};

/** 장애 카드의 반복 상태: "10분마다, 2/6회 발송" (멈췄으면 이유를 붙인다) */
export function repeatStatus(state: RepeatState): string {
  const sent = state.max > 0 ? `${state.sent}/${state.max}회 발송` : `${state.sent}회 발송`;
  const text = `${formatDuration(state.intervalSec, { exact: true })}마다, ${sent}`;
  return state.stopped ? `${text}, ${STOPPED[state.stopped]}` : text;
}

const channelText = (event: IncidentEvent) => [
  (event.channels ?? []).join(', '),
  event.failed?.length ? `실패: ${event.failed.join(', ')}` : '',
  event.rule ? `규칙 ‘${event.rule}’` : '',
].filter(Boolean).join(' · ');

/**
 * 장애 카드의 `알림` 칸: 마지막으로 보낸 시각과 그때의 채널·반복 상태, 그리고 지금 알림이 닿지 않는 채널.
 * 확인·복구 알림은 세지 않는다. 채널마다 마지막 발송만 본다: 처음에 실패했다가 반복 알림이 간 채널은 실패가 아니다.
 */
export function alertSummary(events: IncidentEvent[], repeat?: RepeatState): { sent?: string; detail?: string; failed: string[] } {
  const alerts = events.filter((event) => event.kind === 'alert' || event.kind === 'repeat');
  const last = alerts.filter((event) => event.channels?.length).pop();
  const reached = new Map<string, boolean>();
  for (const event of alerts) {
    event.channels?.forEach((channel) => reached.set(channel, true));
    event.failed?.forEach((channel) => reached.set(channel, false));
  }
  return {
    sent: last && `${formatDateTime(last.at)} 발송`,
    detail: [last?.channels?.join(', '), repeat && (repeat.sent === 0 && !repeat.stopped ? `${formatDuration(repeat.intervalSec, { exact: true })}마다 반복` : repeatStatus(repeat))].filter(Boolean).join(' · ') || undefined,
    failed: [...reached].filter(([, ok]) => !ok).map(([channel]) => channel),
  };
}

/** 반복을 켠 규칙의 알림이 있었는가. 그 규칙의 첫 알림은 비고가 `최초`로 시작한다(서버의 NoteFirst). */
export const hasRepeats = (events: IncidentEvent[]): boolean => events.some((event) => event.kind === 'repeat' || event.kind === 'alert' && event.note?.startsWith('최초'));

/**
 * "이번 장애의 기록" 한 줄: 제목, 둘째 줄, 표시(시작은 그 장애의 상태 모양, 확인·복구는 정상 모양, 발송은 종 아이콘).
 * `repeats`: 반복을 켠 규칙의 알림이 있었던 장애(hasRepeats). 그런 장애만 확인 처리가 반복 알림을 멈춘다.
 * 발송은 상태가 아니라 한 일이라 상태 모양(대기 점선)을 쓰지 않는다. 경고 규칙의 위반은 시작도 `확인 필요` 세모다(startTone).
 */
export function timelineText(event: IncidentEvent, startTone: StatusTone = 'error', repeats = false): { title: string; detail: string; tone: StatusTone | 'sent' } {
  switch (event.kind) {
    case 'start':
      return { title: startTone === 'warn' ? '확인 필요 시작' : '장애 시작', detail: event.message ?? '', tone: startTone };
    case 'ack':
      return {
        title: event.ack ? `${event.ack.by}${subjectParticle(event.ack.by)} 확인 처리` : '확인 처리',
        detail: `${event.ack?.source === 'link' ? '알림 링크' : 'EveryUp 화면'}${repeats ? ', 반복 알림 중지' : ''}`, tone: 'healthy',
      };
    case 'recovered':
      return { title: '복구', detail: '', tone: 'healthy' };
    case 'repeat': {
      const n = /^반복 (\d+)/.exec(event.note ?? '')?.[1];
      return { title: n ? `반복 알림 ${n}회째` : '반복 알림', detail: channelText(event), tone: 'sent' };
    }
    case 'notice':
      return { title: '확인 처리 알림 발송', detail: channelText(event), tone: 'sent' };
    case 'recovery':
      return { title: '복구 알림 발송', detail: channelText(event), tone: 'sent' };
    default:
      return { title: '알림 발송', detail: channelText(event), tone: 'sent' };
  }
}

/** 장애 목록에서 담당자를 한 줄로 표시한다. */
export function ackNote(ack?: Acknowledgement): string {
  return ack ? `담당자 ${ack.by}` : '담당자 없음';
}
