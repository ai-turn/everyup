import type { SystemInfo } from '../../services/api';

// 데모 인프라의 원본 값. mockRouter가 호스트별 값으로 바꿔 실제 화면과 같은 변환을 거친다 — 손으로 적으면
// 실제 Collector 호스트가 낼 수 없는 값(Cached 등)이 데모에만 남는다.
export const mockSystemInfo: SystemInfo = {
  hostname: 'prod-server-01',
  os: 'Ubuntu 22.04 LTS',
  platform: 'linux',
  kernel: '5.15.0-92-generic',
  uptime: 1_234_567,
  ip: '192.168.1.50',
  cpu: { cores: 8, usage: 67.4 },
  memory: { total: 16, used: 11.65, usage: 72.8 },
  disk: { total: 500, used: 206, usage: 41.2, readSpeed: 120, writeSpeed: 80 },
  network: { in: 3.2, out: 1.4 },
};
