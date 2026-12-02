import { useEffect, useState } from 'react';
import { List, ListRow, LoadErrorBanner } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { api, type ApiToken } from '../../services/api';
import { SectionCard } from '../settings/components/SectionCard';
import { lastLoginLabel } from '../users/userDisplay';
import { API_TOKENS_PATH, isExpired } from './tokenDisplay';
import { ChevronRight, KeyRound } from 'lucide-react';

function summaryOf(tokens: ApiToken[] | null): string {
  if (!tokens) return '불러오는 중…';
  const live = tokens.filter((t) => !isExpired(t));
  if (live.length === 0) return '활성 토큰이 없습니다. 스크립트·CI가 API를 부를 때 쓰는 토큰을 만듭니다.';
  const used = live.reduce<string | null>((latest, t) =>
    t.last_used_at && (!latest || new Date(t.last_used_at) > new Date(latest)) ? t.last_used_at : latest, null);
  return `활성 ${live.length}개${used ? `, 마지막 사용 ${lastLoginLabel(used)}` : ''}`;
}

/** 환경 설정 홈의 API 토큰 요약 줄(목업 홈). 관리자에게만 보인다. 읽기 전용 계정에게는 사용자 자리의 "권한" 줄이 말한다. */
export function ApiTokensSection() {
  const { isAdmin } = useAuth();
  const [tokens, setTokens] = useState<ApiToken[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    // 조회 실패를 `없습니다`로 보이지 않는다(DESIGN.md §2.8).
    api.getApiTokens().then((t) => { if (alive) setTokens(t); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [isAdmin, reloadKey]);
  if (!isAdmin) return null;
  return (
    <section id="sec-api-tokens" className="scroll-mt-4">
      <SectionCard title="API 토큰" subtitle="스크립트·CI가 쓰는 접근 키">
        {failed ? (
          <LoadErrorBanner inline title="API 토큰을 불러오지 못했습니다" onRetry={() => { setFailed(false); setReloadKey((k) => k + 1); }} />
        ) : (
          <List label="API 토큰">
            <ListRow to={API_TOKENS_PATH} marker={<KeyRound className="text-text-muted" />} title="API 토큰 관리" detail={summaryOf(tokens)} detailSize="caption"
              trailing={<ChevronRight className="text-text-faint" />} />
          </List>
        )}
      </SectionCard>
    </section>
  );
}
