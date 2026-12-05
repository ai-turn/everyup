import { useEffect, useState } from 'react';
import { ListRow, LoadErrorBanner } from '../../components/common';
import { api, type ApiToken } from '../../services/api';
import { lastLoginLabel } from '../users/userDisplay';
import { API_TOKENS_PATH, isExpired } from './tokenDisplay';
import { ChevronRight, KeyRound } from 'lucide-react';

function summaryOf(tokens: ApiToken[] | null): string {
  if (!tokens) return '불러오는 중…';
  const live = tokens.filter((t) => !isExpired(t));
  if (live.length === 0) return '활성 토큰 없음';
  const used = live.reduce<string | null>((latest, t) =>
    t.last_used_at && (!latest || new Date(t.last_used_at) > new Date(latest)) ? t.last_used_at : latest, null);
  return `활성 ${live.length}개${used ? `, 마지막 사용 ${lastLoginLabel(used)}` : ''}`;
}

/** 환경 설정 홈 `관리` 목록의 API 토큰 줄. 관리자에게만 보인다. */
export function ApiTokensRow() {
  const [tokens, setTokens] = useState<ApiToken[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let alive = true;
    // 조회 실패를 `없습니다`로 보이지 않는다(DESIGN.md §2.8).
    api.getApiTokens().then((t) => { if (alive) setTokens(t); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [reloadKey]);
  if (failed) {
    return <li className="px-3 py-2.5"><LoadErrorBanner inline title="API 토큰을 불러오지 못했습니다" onRetry={() => { setFailed(false); setReloadKey((k) => k + 1); }} /></li>;
  }
  return <ListRow to={API_TOKENS_PATH} marker={<KeyRound className="text-text-muted" />} title="API 토큰 관리" detail={summaryOf(tokens)} detailSize="caption"
    trailing={<ChevronRight className="text-text-faint" />} />;
}
