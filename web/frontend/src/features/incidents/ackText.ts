import type { StatusTone } from '../../components/common';
import type { Acknowledgement, IncidentEvent, IncidentView, RepeatState } from '../../services/api';
import { formatClock, formatDuration, formatIncidentTime } from '../../utils/incidentFormat';
import { formatSeconds } from '../uptime/monitorKind';

/**
 * 이름 뒤의 주격 조사. "김민준" → "이", "박지호" → "가". 영문은 한국어로 읽는 끝소리로 고른다
 * ("admin" → "이", "ci-deploy" → "가"). 서버의 확인 알림(alerter.SubjectParticle)과 같은 규칙이다.
 */
export function subjectParticle(name: string): '이' | '가' {
  return endsWithVowel(name) ? '가' : '이';
}

/** 목적격 조사(`모니터를`, `장애 이력을`). 받침은 subjectParticle과 같은 규칙으로 본다. */
export function objectParticle(name: string): '을' | '를' {
  return endsWithVowel(name) ? '를' : '을';
}

function endsWithVowel(name: string): boolean {
  const last = [...name].pop() ?? '';
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 === 0;
  if (/[0-9]/.test(last)) return '2459'.includes(last);
  return /[aeiouyw]/i.test(last);
}

/** 오늘이면 시:분, 아니면 날짜와 시:분. 확인한 시각은 짧게 한 번 보인다. */
const ackTime = (at: string) => {
  const day = formatIncidentTime(at);
  const clock = formatClock(at);
  return day === clock ? clock : `${day} ${clock}`;
};

/** "김민준이 12:41에 확인" */
export function ackLabel(ack: Acknowledgement): string {
  return `${ack.by}${subjectParticle(ack.by)} ${ackTime(ack.at)}에 확인`;
}

/**
 * 알림 링크 화면(`/incidents/:id`)의 상태 줄 뒤 사실들: `시작 12:41`, `경과 45분`(복구됐으면 `지속 1시간`), `규칙 CPU 높음`.
 * 시각은 다른 화면처럼 오늘이면 시:분, 그 전이면 날짜를 붙인다.
 */
export function incidentFacts(incident: Pick<IncidentView, 'startedAt' | 'resolvedAt' | 'rule'>, now = Date.now()): string[] {
  const end = incident.resolvedAt ? Date.parse(incident.resolvedAt) : now;
  const seconds = Math.max(0, Math.round((end - Date.parse(incident.startedAt)) / 1000));
  return [
    `시작 ${ackTime(incident.startedAt)}`,
    `${incident.resolvedAt ? '지속' : '경과'} ${formatDuration(seconds)}`,
    ...(incident.rule ? [`규칙 ${incident.rule}`] : []),
  ];
}

/** 장애 이력 행의 둘째 줄: "12:41, 알림 링크" */
export function ackDetail(ack: Acknowledgement): string {
  return `${ackTime(ack.at)}, ${ack.source === 'link' ? '알림 링크' : '화면에서'}`;
}

/** 규칙 폼의 접힌 줄과 규칙 목록: "확인할 때까지 10분마다, 최대 6회" / "끔" */
export function repeatSummary(intervalSec = 0, max = 0): string {
  if (intervalSec <= 0) return '끔';
  return `확인할 때까지 ${formatSeconds(intervalSec)}마다, ${max > 0 ? `최대 ${max}회` : '복구될 때까지'}`;
}

const STOPPED: Record<NonNullable<RepeatState['stopped']>, string> = {
  acked: '확인으로 중지', max: '최대 횟수 도달', maintenance: '점검 시간으로 중지', off: '반복 꺼짐',
};

/** 모니터 정보의 `반복 알림` 값: "10분마다, 2/6회 보냄" (멈췄으면 이유를 붙인다) */
export function repeatStatus(state: RepeatState): string {
  const sent = state.max > 0 ? `${state.sent}/${state.max}회 보냄` : `${state.sent}회 보냄`;
  const text = `${formatSeconds(state.intervalSec)}마다, ${sent}`;
  return state.stopped ? `${text}, ${STOPPED[state.stopped]}` : text;
}

const channelText = (event: IncidentEvent) => [
  (event.channels ?? []).join(', '),
  event.failed?.length ? `실패: ${event.failed.join(', ')}` : '',
  event.rule ? `규칙 ‘${event.rule}’` : '',
].filter(Boolean).join(' · ');

/**
 * "이번 장애의 기록" 한 줄: 제목, 둘째 줄, 표시(시작은 장애, 확인·복구는 정상 모양, 발송은 종 아이콘).
 * 발송은 상태가 아니라 한 일이라 상태 모양(대기 점선)을 쓰지 않는다.
 */
export function timelineText(event: IncidentEvent): { title: string; detail: string; tone: StatusTone | 'sent' } {
  switch (event.kind) {
    case 'start':
      return { title: '장애 시작', detail: event.message ?? '', tone: 'error' };
    case 'ack':
      return {
        title: event.ack ? `${event.ack.by}${subjectParticle(event.ack.by)} 확인` : '확인',
        detail: `${event.ack?.source === 'link' ? '알림 링크' : '화면에서'}, 반복 알림 중지`, tone: 'healthy',
      };
    case 'recovered':
      return { title: '복구', detail: '', tone: 'healthy' };
    case 'repeat': {
      const n = /^반복 (\d+)/.exec(event.note ?? '')?.[1];
      return { title: n ? `반복 알림 ${n}회째` : '반복 알림', detail: channelText(event), tone: 'sent' };
    }
    case 'notice':
      return { title: '확인 알림 보냄', detail: channelText(event), tone: 'sent' };
    case 'recovery':
      return { title: '복구 알림 보냄', detail: channelText(event), tone: 'sent' };
    default:
      return { title: '알림 보냄', detail: channelText(event), tone: 'sent' };
  }
}
