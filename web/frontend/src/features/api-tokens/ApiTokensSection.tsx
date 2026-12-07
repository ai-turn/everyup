import { api, type ApiToken } from '../../services/api';
import { SummaryRow } from '../settings/components/SummaryRow';
import { lastLoginLabel } from '../users/userDisplay';
import { API_TOKENS_PATH, isExpired } from './tokenDisplay';
import { KeyRound } from 'lucide-react';

function summaryOf(tokens: ApiToken[]): string {
  const live = tokens.filter((t) => !isExpired(t));
  if (live.length === 0) return '활성 토큰 없음';
  const used = live.reduce<string | null>((latest, t) =>
    t.last_used_at && (!latest || new Date(t.last_used_at) > new Date(latest)) ? t.last_used_at : latest, null);
  return `활성 ${live.length.toLocaleString()}개${used ? `, 마지막 사용 ${lastLoginLabel(used)}` : ''}`;
}

const loadSummary = () => api.getApiTokens().then(summaryOf);

/** 환경 설정 홈 `관리` 목록의 API 토큰 줄. 관리자에게만 보인다. 불러오기·실패·다시 시도는 SummaryRow가 맡는다. */
export function ApiTokensRow() {
  return <SummaryRow to={API_TOKENS_PATH} icon={KeyRound} title="API 토큰" load={loadSummary}
    failedTitle="API 토큰을 불러오지 못했습니다" retryLabel="API 토큰 다시 시도" />;
}
