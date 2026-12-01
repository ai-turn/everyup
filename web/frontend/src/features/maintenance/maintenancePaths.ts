/** 환경 설정 › 점검 시간. `?edit=<id>`면 그 점검의 수정 창을 연다(모니터 상세의 `수정`). */
export const MAINTENANCE_PATH = '/settings/maintenance';
export const maintenanceEditPath = (id: string) => `${MAINTENANCE_PATH}?edit=${encodeURIComponent(id)}`;
