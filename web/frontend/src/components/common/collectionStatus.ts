import type { StatusTone } from './statusTone';

export type CollectionStatus = 'collecting' | 'partial' | 'delayed' | 'quiet' | 'waiting' | 'not-configured';

// 상태 점 없이 문구만 필요한 자리(예: 서버 탭 인프라 상태 줄의 원인)도 같은 말을 쓴다.
export const COLLECTION_STATUS_LABEL: Record<CollectionStatus, string> = {
  collecting: '수집 중',
  partial: '부분 수집',
  delayed: '수집 지연',
  // 로그는 사건이 있을 때만 온다. 하루 조용한 앱은 수집 문제가 아니므로 `수집 지연`(확인 필요)이라 하지 않는다(DESIGN §5.4).
  quiet: '24시간 수신 없음',
  waiting: '수신 대기',
  'not-configured': '미설정',
};

// Spectrum의 semantic 변형 매핑: positive=collecting, notice(pending/syncing)=partial·delayed,
// neutral(not started)=quiet·waiting·not-configured.
export const COLLECTION_STATUS_TONE: Record<CollectionStatus, StatusTone> = {
  collecting: 'healthy',
  partial: 'warn',
  delayed: 'warn',
  quiet: 'idle',
  waiting: 'idle',
  'not-configured': 'idle',
};
