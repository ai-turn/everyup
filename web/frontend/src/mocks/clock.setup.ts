import { vi } from 'vitest';

// 데모 값은 지금 시각에서 계산한다. 테스트가 도는 시각에 결과가 달라지지 않게 시계를 고정한다.
// 다른 시각에서도 맞는지 볼 때: DEMO_AT=2027-01-01T03:00:00Z pnpm test mocks
vi.setSystemTime(import.meta.env.DEMO_AT);
