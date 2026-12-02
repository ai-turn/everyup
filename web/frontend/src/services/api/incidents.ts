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

/** 알림 메시지의 `확인하기` 링크가 여는 장애(업타임) 또는 규칙 위반(자원·API 요청). */
export interface IncidentView {
  /** "12"는 업타임 장애, "b-5"는 규칙 위반이다. */
  id: string;
  kind: 'outage' | 'breach';
  targetName: string;
  targetPath: string;
  message?: string;
  startedAt: string;
  resolvedAt?: string;
  ack?: Acknowledgement;
}

export const incidentsApi = {
  getIncident: (id: string) => request<IncidentView>(`/incidents/${encodeURIComponent(id)}`),
  ackIncident: (id: string, source: Acknowledgement['source'] = 'screen') =>
    request<IncidentView>(`/incidents/${encodeURIComponent(id)}/ack`, { method: 'POST', body: JSON.stringify({ source }) }),
  unackIncident: (id: string) => request<IncidentView>(`/incidents/${encodeURIComponent(id)}/ack`, { method: 'DELETE' }),
};
