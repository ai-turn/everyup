import { request } from './base';

export type MaintenanceRepeat = 'once' | 'weekly';
export type MaintenanceState = 'upcoming' | 'active' | 'past';

/** 점검 시간 입력. 서버를 고르면 그 서버 전체(나중에 추가한 것도)가 대상이다: 알림은 모든 종류를 끄고, 모니터의 체크는 업타임에서 뺀다. */
export interface MaintenanceInput {
  name: string;
  serverIds: string[];
  monitorIds: string[];
  repeat: MaintenanceRepeat;
  /** 한 번의 시작과 종료(ISO). 매주면 서버가 정하는 적용 기간이고 보내도 무시된다. */
  startsAt?: string;
  endsAt?: string;
  /** 매주만. 0 = 일요일. */
  weekdays: number[];
  /** 매주만. `HH:MM`(timezone 기준). 종료가 시작보다 이르면 다음 날 끝난다. */
  startTime?: string;
  endTime?: string;
  timezone: string;
  suppressAlerts: boolean;
}

export interface MaintenanceOccurrence { startsAt: string; endsAt: string }

export interface MaintenanceTarget {
  kind: 'server' | 'monitor';
  id: string;
  name: string;
  /** 서버만. 지금 그 서버에 있는 업타임 모니터 수. */
  monitorCount?: number;
}

export interface MaintenanceWindow extends MaintenanceInput {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** 매주 반복은 끝내거나 일정을 바꿔 새 행이 이어받으면 지난 점검이 된다. */
  state: MaintenanceState;
  /** 진행 중이면 지금 회차, 예정이면 다음 회차, 지났으면 마지막 회차. */
  occurrence?: MaintenanceOccurrence;
  /** 지워진 서버·모니터는 빠진다. */
  targets: MaintenanceTarget[];
  /** 지금 이 점검에 걸리는 업타임 모니터 수. */
  monitorCount: number;
}

/** 모니터 하나에 걸린 점검 회차. 그 사이 체크는 업타임에 세지 않는다. */
export interface MonitorMaintenance {
  windowId: string;
  name: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
  checks: number;
  failures: number;
}

/** 모니터가 지금 들어 있는 점검. */
export interface ActiveMaintenance {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  suppressAlerts: boolean;
}

export const maintenanceApi = {
  getMaintenanceWindows: () => request<MaintenanceWindow[]>('/maintenance-windows'),
  createMaintenanceWindow: (data: MaintenanceInput) =>
    request<MaintenanceWindow>('/maintenance-windows', { method: 'POST', body: JSON.stringify(data) }),
  updateMaintenanceWindow: (id: string, data: MaintenanceInput) =>
    request<MaintenanceWindow>(`/maintenance-windows/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  /** 진행 중인 회차를 지금 끝낸다. 이어지는 점검을 돌려준다: 매주면 다음 회차가 든 점검, 한 번이면 끝난 그 점검. */
  endMaintenanceWindow: (id: string) => request<MaintenanceWindow>(`/maintenance-windows/${id}/end`, { method: 'POST' }),
  deleteMaintenanceWindow: (id: string) => request<void>(`/maintenance-windows/${id}`, { method: 'DELETE' }),
  getUptimeMonitorMaintenance: (id: string, days = 90) =>
    request<MonitorMaintenance[]>(`/services/${id}/maintenance?days=${days}`),
};
