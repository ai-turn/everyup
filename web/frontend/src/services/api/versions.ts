import { request } from './base';

/** 프로그램을 쓰는 곳. `id`는 컨테이너의 키 또는 앱의 ID다. */
export interface VersionPlace {
  kind: 'server' | 'container' | 'app' | 'other';
  id?: string;
  name: string;
  serverId?: string;
  serverName?: string;
  /** 하루 넘게 새 목록이 오지 않은 곳만. 그 뒤로 버전이 바뀌었을 수 있다. */
  collectedAt?: string;
}

/** 이름과 버전 하나. 직접 입력한 항목은 `id`가 있고 쓰는 곳이 하나다. */
export interface VersionRow {
  id?: string;
  name: string;
  version: string;
  /** 이름이 다른 원본 패키지. 취약점 소식은 원본 이름으로 나온다(libssl3 ← openssl). */
  source?: string;
  manual: boolean;
  places: VersionPlace[];
}

export interface VersionList {
  rows: VersionRow[];
  total: number;
  /** 검색해야 보이는 패키지 수. 검색 결과에는 없다. */
  packages?: number;
  /** 목록을 보낸 적이 없거나(collectedAt 없음) 하루 넘게 보내지 않은 서버. */
  silent: VersionPlace[];
  /** 설치된 패키지를 읽지 못한 서버와 컨테이너. */
  unread: VersionPlace[];
}

/** 쓰는 곳은 서버(serverId)와 자유로운 이름(place) 중 하나다. */
export type ManualVersionInput = { name: string; version: string } & ({ serverId: string } | { place: string });

export const versionsApi = {
  getVersions: ({ q, serverId, limit }: { q?: string; serverId?: string; limit?: number } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (serverId) params.set('serverId', serverId);
    if (limit) params.set('limit', String(limit));
    return request<VersionList>(`/versions?${params}`);
  },
  createVersion: (data: ManualVersionInput) => request<void>('/versions', { method: 'POST', body: JSON.stringify(data) }),
  updateVersion: (id: string, data: ManualVersionInput) => request<void>(`/versions/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteVersion: (id: string) => request<void>(`/versions/${id}`, { method: 'DELETE' }),
};
