import type { Acknowledgement, RepeatState } from '../../services/api';
import { formatClock, formatIncidentTime } from '../../utils/incidentFormat';

/**
 * 이름 뒤의 주격 조사. "김민준" → "이", "박지호" → "가". 영문은 한국어로 읽는 끝소리로 고른다
 * ("admin" → "이", "ci-deploy" → "가"). 서버의 확인 알림(alerter.SubjectParticle)과 같은 규칙이다.
 */
export function subjectParticle(name: string): '이' | '가' {
  const last = [...name].pop() ?? '';
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 === 0 ? '가' : '이';
  if (/[0-9]/.test(last)) return '2459'.includes(last) ? '가' : '이';
  return /[aeiouyw]/i.test(last) ? '가' : '이';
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

/** 장애 이력 행의 둘째 줄: "12:41, 알림 링크" */
export function ackDetail(ack: Acknowledgement): string {
  return `${ackTime(ack.at)}, ${ack.source === 'link' ? '알림 링크' : '화면에서'}`;
}

/** 600 → "10분", 3600 → "1시간", 5400 → "90분" */
export function formatInterval(sec: number): string {
  if (sec % 3600 === 0) return `${sec / 3600}시간`;
  return `${Math.round(sec / 60)}분`;
}

/** 규칙 폼의 접힌 줄과 규칙 목록: "확인할 때까지 10분마다, 최대 6회" / "끔" */
export function repeatSummary(intervalSec = 0, max = 0): string {
  if (intervalSec <= 0) return '끔';
  return `확인할 때까지 ${formatInterval(intervalSec)}마다, ${max > 0 ? `최대 ${max}회` : '복구될 때까지'}`;
}

const STOPPED: Record<NonNullable<RepeatState['stopped']>, string> = {
  acked: '확인으로 중지', max: '최대 횟수 도달', maintenance: '점검 시간으로 중지', off: '반복 꺼짐',
};

/** 모니터 머리말: "반복 알림: 10분마다, 2/6회 보냄" (멈췄으면 이유를 붙인다) */
export function repeatStatus(state: RepeatState): string {
  const sent = state.max > 0 ? `${state.sent}/${state.max}회 보냄` : `${state.sent}회 보냄`;
  const text = `반복 알림: ${formatInterval(state.intervalSec)}마다, ${sent}`;
  return state.stopped ? `${text}, ${STOPPED[state.stopped]}` : text;
}
