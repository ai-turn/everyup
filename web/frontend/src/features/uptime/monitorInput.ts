import type { UptimeMonitor, UptimeMonitorInput } from '../../services/api';

// PUT은 전체 설정을 받는다. 일시정지나 이동처럼 한 값만 바꿀 때도 나머지를 현재 값으로 채운다.
// 수정 요청에는 항상 소속 서버를 넣는다(설계 5.5). 빼면 백엔드는 서버 화면 이전의 요청으로 처리한다.
// 헤더·본문·키워드도 함께 보낸다. 빠뜨리면 일시정지만 해도 지워진다(가려진 헤더 값은 서버가 유지한다).
export const monitorInput = (monitor: UptimeMonitor, changes: Partial<UptimeMonitorInput> = {}): UptimeMonitorInput => ({
  name: monitor.name, serverId: monitor.serverId, type: monitor.type, url: monitor.type === 'http' ? monitor.url : undefined,
  host: monitor.type === 'http' ? undefined : monitor.url, port: monitor.port, method: monitor.method,
  headers: monitor.headers, body: monitor.body,
  keyword: monitor.keyword, keywordMode: monitor.keywordMode, keywordCaseSensitive: monitor.keywordCaseSensitive,
  expectedStatus: monitor.expectedStatus, timeout: monitor.timeout, interval: monitor.interval, isActive: monitor.isActive,
  gracePeriod: monitor.gracePeriod,
  ...changes,
});
