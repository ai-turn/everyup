import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { ListRow, ListRowError } from '../../../components/common';

/**
 * 환경 설정 홈 `관리` 목록의 하위 페이지 줄: 아이콘, 제목, 둘째 줄 요약, 꺾쇠.
 * 요약은 불러오는 중이면 `불러오는 중…`이고, 실패하면 공용 `ListRowError`(줄 정렬선 유지, 무엇을 다시 하는지 밝힌 다시 시도)다.
 * 조회·실패·다시 시도 상태를 줄마다 복사하지 않으려고 둔다. `load`는 렌더마다 새로 만들지 않는다(모듈 함수를 넘긴다).
 */
export function SummaryRow({ to, icon: Icon, title, load, failedTitle, retryLabel }: {
  to: string; icon: LucideIcon; title: string; load: () => Promise<string>;
  /** 실패 줄의 제목(`점검 시간을 불러오지 못했습니다`)과 다시 시도 버튼 이름(`점검 시간 다시 시도`). */
  failedTitle: string; retryLabel: string;
}) {
  // undefined = 불러오는 중, null = 실패. 실패를 `0건`이나 빈 줄로 보이지 않는다(DESIGN.md §2.8).
  const [summary, setSummary] = useState<string | null | undefined>(undefined);
  const [retrying, setRetrying] = useState(false);
  const fetchSummary = useCallback(() => load().then((text) => text, () => null), [load]);
  useEffect(() => {
    let alive = true;
    void fetchSummary().then((text) => { if (alive) setSummary(text); });
    return () => { alive = false; };
  }, [fetchSummary]);
  // 다시 시도하는 동안에도 실패 줄을 남긴다(버튼이 바쁜 채 포커스를 지킨다). 성공하면 줄이 바뀌고 포커스는 ListRowError가 영역으로 돌린다.
  const retry = () => {
    setRetrying(true);
    void fetchSummary().then((text) => { setSummary(text); setRetrying(false); });
  };

  if (summary === null) return <ListRowError title={failedTitle} retryLabel={retryLabel} retrying={retrying} onRetry={retry} />;
  return <ListRow to={to} marker={<Icon className="text-text-muted" />} title={title} detailSize="caption"
    detail={summary === undefined ? '불러오는 중…' : summary}
    trailing={<ChevronRight className="text-text-faint" />} />;
}
