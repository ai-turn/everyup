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

export const incidentsApi = {
  getIncidentEvents: (id: string) => request<IncidentEvent[]>(`/incidents/${encodeURIComponent(id)}/timeline`),
  getIncident: (id: string) => request<IncidentView>(`/incidents/${encodeURIComponent(id)}`),
  ackIncident: (id: string, source: Acknowledgement['source'] = 'screen') =>
    request<IncidentView>(`/incidents/${encodeURIComponent(id)}/ack`, { method: 'POST', body: JSON.stringify({ source }) }),
  unackIncident: (id: string) => request<IncidentView>(`/incidents/${encodeURIComponent(id)}/ack`, { method: 'DELETE' }),
};
