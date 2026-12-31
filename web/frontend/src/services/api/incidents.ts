import { request } from './base';

/** 장애나 규칙 위반을 누가 맡았는지(확인). 이름은 사용자 이름이거나 `토큰 <이름>`이다. */
export interface Acknowledgement {
  by: string;
  /** 토큰이 확인했으면 없다. 해제는 확인한 본인과 관리자만 할 수 있다. */
  byUserId?: number;
  at: string;
  source: 'screen' | 'link';
}

/** 진행 중 장애의 반복 알림. `stopped`는 멈춘 이유(acked·max·off·maintenance), 반복 중이면 없다. */
export interface RepeatState {
  intervalSec: number;
  sent: number;
  max: number;
  stopped?: 'acked' | 'max' | 'off' | 'maintenance';
}

/** 알림 메시지의 `확인 처리` 링크가 여는 장애(업타임) 또는 규칙 위반(자원·API 요청). */
export interface IncidentView {
  /** "12"는 업타임 장애, "b-5"는 규칙 위반이다. */
  id: string;
  kind: 'outage' | 'breach';
  targetName: string;
  /** 업타임 모니터 ID, 자원 규칙 위반은 그 호스트 ID, API 요청 규칙 위반은 `-`. 화면이 차트를 고른다. */
  targetId: string;
  targetPath: string;
  message?: string;
  /** 규칙 위반만: 알린 규칙의 이름 */
  rule?: string;
  /** 규칙 위반만: 그 규칙의 지표(`memory`) */
  metric?: string;
  /** 디스크 남은 시간 규칙의 위반만: 그 디스크의 마운트 경로. 디스크를 하나만 재는 서버는 빈 글자다. */
  disk?: string;
  /** 업타임 장애는 critical, 규칙 위반은 그 규칙의 심각도. 상태 줄의 `장애`·`확인 필요`를 고른다(incidentTone) */
  severity?: 'critical' | 'warning' | 'info';
  /** 대상이 속한 서버. 머리말의 `서버` 행이 링크한다 */
  serverId?: string;
  serverName?: string;
  startedAt: string;
  resolvedAt?: string;
  ack?: Acknowledgement;
}

/** 모니터 화면 "이번 장애의 기록"의 한 줄. 문구는 화면이 만든다(features/incidents/ackText.ts의 timelineText). */
export interface IncidentEvent {
  at: string;
  kind: 'start' | 'alert' | 'repeat' | 'recovery' | 'notice' | 'ack' | 'recovered';
  /** start: 장애 원인 */
  message?: string;
  rule?: string;
  channels?: string[];
  /** 보내지 못한 채널 */
  failed?: string[];
  /** 발송 이력의 비고(`반복 2/6`, `박지호 확인으로 중지 (반복 1/6 뒤)`) */
  note?: string;
  ack?: Acknowledgement;
}

export interface IncidentCounts { count: number; errors: number }
/** 앱(serviceId)이나 컨테이너(agentId, serviceKey) 하나의 앞뒤 건수. 로그는 `errors`만 센다. */
export interface IncidentSourceChange { serviceId?: string; agentId?: string; serviceKey?: string; before: IncidentCounts; after: IncidentCounts }
/** 앞뒤의 평균 사용률(%) */
export interface IncidentUsageChange { before: number; after: number }

/** 업타임 장애의 서버를 마지막 정상 체크 전과 첫 실패 체크 후의 같은 길이로 견준 값. */
export interface IncidentCompare {
  /** 마지막 정상 체크. 기록이 없거나 바로 앞이 다른 장애였으면 null이고 견주지 않는다. */
  normalUntil: string | null;
  /** 첫 실패 체크. 장애 시작(연속 실패가 기준을 채운 때)보다 이르다. */
  failedFrom: string | null;
  /** 앞뒤 각각의 길이. 견주기에 아직 이르면 0이다. */
  seconds: number;
  /** null이면 직전 기록이 보관 기간을 지나 지워졌다. */
  requests: IncidentSourceChange[] | null;
  logs: IncidentSourceChange[] | null;
  /** 어느 한쪽이라도 받은 값이 없으면 null이다. */
  cpu: IncidentUsageChange | null;
  memory: IncidentUsageChange | null;
  /** 불러오지 못한 부분(requests, logs, usage) */
  failed: string[];
}

export const incidentsApi = {
  getIncidentCompare: (id: number | string) => request<IncidentCompare>(`/incidents/${id}/compare`),
  getIncidentEvents: (id: string) => request<IncidentEvent[]>(`/incidents/${encodeURIComponent(id)}/timeline`),
  getIncident: (id: string) => request<IncidentView>(`/incidents/${encodeURIComponent(id)}`),
  ackIncident: (id: string, source: Acknowledgement['source'] = 'screen') =>
    request<IncidentView>(`/incidents/${encodeURIComponent(id)}/ack`, { method: 'POST', body: JSON.stringify({ source }) }),
  unackIncident: (id: string) => request<IncidentView>(`/incidents/${encodeURIComponent(id)}/ack`, { method: 'DELETE' }),
};
