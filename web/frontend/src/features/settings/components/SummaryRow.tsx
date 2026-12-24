import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, RefreshCwOff, type LucideIcon } from 'lucide-react';
import { Button } from '../../../components/common';
import { useFocusRegionOnRemoval } from '../../../hooks/useFocusRegionOnRemoval';
import { SETTING_ROW } from './SettingRow';

const LINE = 'relative border-border not-first:border-t';

/** 첫째 열: 표지(20px 열)와 제목. */
function Name({ icon, title }: { icon: ReactNode; title: string }) {
  return <span className="flex min-w-0 gap-3">
    <span className="flex h-5 min-w-5 items-center justify-center">{icon}</span>
    <span className="min-w-0 wrap-anywhere type-label text-text">{title}</span>
  </span>;
}

/** 요약을 불러오지 못한 줄. 두 열은 그대로고 다시 시도가 둘째 열에 선다. 여러 줄이 한꺼번에 끼어들지 않게 role="status"다. */
function SummaryRowError({ title, retryLabel, retrying, onRetry }: { title: string; retryLabel: string; retrying: boolean; onRetry: () => void }) {
  const ref = useFocusRegionOnRemoval();
  return <li className={LINE}>
    <div ref={ref} role="status" className={SETTING_ROW}>
      <Name icon={<RefreshCwOff className="text-attn-text" />} title={title} />
      <Button size="sm" variant="secondary" className="min-w-28 justify-self-start max-sm:ms-8" loading={retrying} onClick={onRetry}>{retryLabel}</Button>
    </div>
  </li>;
}

/**
 * 환경 설정 홈 `관리` 목록의 하위 페이지 줄: 첫째 열에 아이콘과 제목, 둘째 열에 요약, 오른쪽 끝에 꺾쇠. 좁으면 요약이 제목 아래로 내려간다.
 * 요약은 불러오는 중이면 `불러오는 중…`이고, 실패하면 다시 시도가 그 자리에 선다(무엇을 다시 하는지 밝힌다).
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
  // 다시 시도하는 동안에도 실패 줄을 남긴다(버튼이 바쁜 채 포커스를 지킨다). 성공하면 줄이 바뀌고 포커스는 SummaryRowError가 영역으로 돌린다.
  const retry = () => {
    setRetrying(true);
    void fetchSummary().then((text) => { setSummary(text); setRetrying(false); });
  };

  if (summary === null) return <SummaryRowError title={failedTitle} retryLabel={retryLabel} retrying={retrying} onRetry={retry} />;
  return <li className={LINE}>
    <Link to={to} className={`${SETTING_ROW} row-inset transition-colors hover:bg-surface-hover active:bg-surface-active focus-visible:relative max-sm:gap-y-intra`}>
      <Name icon={<Icon className="text-text-muted" />} title={title} />
      <span className="min-w-0 pe-6 wrap-anywhere type-body tabular-nums text-text-muted max-sm:ps-8">{summary === undefined ? '불러오는 중…' : summary}</span>
      {/* 꺾쇠는 두 열 밖이다: 열의 폭을 줄이면 이 줄의 둘째 열만 옆으로 밀린다. */}
      <ChevronRight className="absolute end-2.5 top-3.5 text-text-faint" />
    </Link>
  </li>;
}
