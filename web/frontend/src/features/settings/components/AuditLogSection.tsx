import { useEffect, useState } from 'react';
import { ListRow, LoadErrorBanner } from '../../../components/common';
import { api } from '../../../services/api';
import { AUDIT_PATH, auditSummary } from '../../audit/auditDisplay';
import { ChevronRight, ScrollText } from 'lucide-react';

/**
 * 환경 설정 홈 `관리` 목록의 감사 로그 줄. 관리자에게만 보이고, 하위 페이지(/settings/audit)로 간다.
 * 예전의 "요청·응답 본문 열람 기록" 섹션은 그 페이지의 종류 `바디 열람`으로 들어갔다.
 */
export function AuditLogRow() {
  const [summary, setSummary] = useState('');
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let alive = true;
    // ponytail: 로그인 실패 수는 지난 24시간의 최근 500건에서 센다. 하루 500건을 넘는 설치가 생기면 서버 집계로 바꾼다.
    api.getAuditLog({ period: '24h', limit: 500 })
      .then((page) => { if (alive) setSummary(auditSummary(page.events, page.total)); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [reloadKey]);

  // 조회 실패를 `0건`으로 보이지 않는다(DESIGN.md §2.8).
  if (failed) {
    return <li className="px-3 py-2.5"><LoadErrorBanner inline title="감사 로그를 불러오지 못했습니다" onRetry={() => { setFailed(false); setReloadKey((k) => k + 1); }} /></li>;
  }
  return <ListRow to={AUDIT_PATH} marker={<ScrollText className="text-text-muted" />} title="감사 로그 보기" detail={summary || ' '} detailSize="caption"
    trailing={<ChevronRight className="text-text-faint" />} />;
}
