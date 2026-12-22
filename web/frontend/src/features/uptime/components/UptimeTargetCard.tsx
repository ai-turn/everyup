import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ResourceCardHeader, Truncate } from '../../../components/common';

interface UptimeTargetCardProps {
  to: string;
  returnTo?: string;
  title: string;
  subtitle?: string;
  status: ReactNode;
  endpoint: string;
  /** 주소처럼 기계가 쓰는 값인가(고정폭). 정기 작업의 `신호 대기` 같은 문장은 아니다. */
  endpointMono?: boolean;
  meta?: ReactNode;
  actions?: ReactNode;
}

export function UptimeTargetCard({
  to, returnTo, title, subtitle, status, endpoint, endpointMono = true, meta, actions,
}: UptimeTargetCardProps) {
  return (
    // ponytail: stretched link — 카드 전체가 링크지만 상태 토글은 <a> 밖에 둔다
    // 선택한 카드는 체크 상자만이 아니라 올라온 면과 3:1 선으로도 보인다(card-interactive의 :has(input:checked)).
    <article data-layout-card className="card-interactive relative flex flex-col gap-heading surface-card p-5">
      <ResourceCardHeader
        title={
          // 이름은 자르지 않고 줄을 바꾼다. 잘린 제목 상자가 링크의 포커스 링도 함께 잘랐다.
          <h3 className="type-card-title text-text wrap-anywhere">
            <Link to={to} state={returnTo ? { returnTo } : undefined} className="after:absolute after:inset-0 after:rounded-card">{title}</Link>
          </h3>
        }
        subtitle={subtitle}
        status={status}
      />
      {/* 늘어진 링크(::after) 위에 올려야 잘린 주소의 힌트가 마우스·키보드로 열린다. */}
      <Truncate text={endpoint} className={`relative text-xs text-text-faint ${endpointMono ? 'font-mono' : ''}`} />
      {(meta || actions) && (
        <div className="flex flex-1 flex-wrap content-between items-center justify-between gap-x-2 gap-y-4">
          {meta}
          {actions && <div className="relative ml-auto">{actions}</div>}
        </div>
      )}
    </article>
  );
}
