import { request } from './base';

export type StatusPageTheme = 'visitor' | 'light' | 'dark';

/** 공개 페이지의 한 줄. serviceId가 없으면 구역 제목이다(그룹이 아니다, ADR 0013). */
export interface StatusPageEntry {
  serviceId?: string;
  name: string;
  /** 배지 주소의 모니터 자리. 표시 이름에서 서버가 만든다(읽기 전용). */
  badgeSlug?: string;
}

export interface StatusPage {
  id: number;
  slug: string;
  name: string;
  hasLogo: boolean;
  theme: StatusPageTheme;
  timezone: string;
  published: boolean;
  showUptime: boolean;
  showIncidents: boolean;
  showMaintenance: boolean;
  showResponseTime: boolean;
  entries: StatusPageEntry[];
  updatedAt: string;
}

/** 저장 요청. logo는 data URL이고, ""는 지우기, 생략은 그대로 둔다. */
export type StatusPageInput = Omit<StatusPage, 'id' | 'hasLogo' | 'updatedAt'> & { logo?: string };

export interface StatusPageSummary {
  id: number;
  slug: string;
  name: string;
  published: boolean;
  monitorCount: number;
}

export type PublicMonitorStatus = 'up' | 'down' | 'maintenance' | 'pending' | 'paused';

export interface PublicMonitor {
  name: string;
  status: PublicMonitorStatus;
  /** 90일 업타임(일별 업타임의 평균, 앱과 같은 값). 기록이 없으면 null. */
  uptime: number | null;
  /** 90일 띠의 날. uptime은 점검 중 체크를 뺀 값이고 그날 체크가 모두 점검 중이면 없다. maintenance는 점검이 걸린 날(빗금). */
  days: { date: string; uptime?: number; maintenance?: boolean }[];
  downSince?: string;
  responseTimes?: { time: string; ms: number }[];
}

export interface PublicStatusItem {
  section?: string;
  monitor?: PublicMonitor;
}

/** 공개 페이지의 "예정된 점검". 이름·시각·영향받는 표시 이름뿐이다. */
export interface PublicMaintenance {
  name: string;
  startsAt: string;
  endsAt: string;
  ongoing: boolean;
  monitors: string[];
}

export interface PublicIncident {
  monitor: string;
  startedAt: string;
  endedAt?: string;
}

/** 공개 페이지가 받는 전부. 표시 이름과 계산한 값만 있다: 내부 이름·주소·ID·오류 문구는 없다. */
export interface PublicStatusPage {
  name: string;
  logoUrl?: string;
  theme: StatusPageTheme;
  timezone: string;
  showUptime: boolean;
  showIncidents: boolean;
  showMaintenance: boolean;
  showResponseTime: boolean;
  items: PublicStatusItem[];
  incidents: PublicIncident[];
  /** 진행 중·예정 점검(표시 옵션이 켜져 있을 때만). */
  maintenances: PublicMaintenance[];
  lastCheckAt?: string;
  generatedAt: string;
}

export const statusPagesApi = {
  getStatusPages: () => request<StatusPageSummary[]>('/status-pages'),
  createStatusPage: (input: { name?: string; timezone?: string }) =>
    request<StatusPage>('/status-pages', { method: 'POST', body: JSON.stringify(input) }),
  getStatusPage: (id: number) => request<StatusPage>(`/status-pages/${id}`),
  updateStatusPage: (id: number, input: StatusPageInput) =>
    request<StatusPage>(`/status-pages/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteStatusPage: (id: number) => request<void>(`/status-pages/${id}`, { method: 'DELETE' }),
  getStatusPagePreview: (id: number) => request<PublicStatusPage>(`/status-pages/${id}/preview`),
};

/** 로그인 없는 공개 페이지용. 401로 로그인 화면에 보내지 않는다. */
export const getPublicStatusPage = (slug: string) =>
  request<PublicStatusPage>(`/public/status/${encodeURIComponent(slug)}`, undefined, { redirectOnUnauthorized: false });
