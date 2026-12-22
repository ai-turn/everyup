import type { ReactNode } from 'react';
import { Truncate } from './Tooltip';

interface ResourceCardHeaderProps {
  title: ReactNode;
  badge?: ReactNode;
  subtitle?: string;
  reserveSubtitle?: boolean;
  status?: ReactNode;
}

// 대상 아이콘은 뺐다 — 한 목록의 카드가 전부 같은 아이콘을 달고 있어서(업타임=monitor_heart,
// API=api, …) 카드끼리 구분되는 정보가 0이었다. 종류는 페이지 제목과 사이드바가 이미 말한다.
// 아이콘이 사라지면서 카드 안의 좌측 기준선도 자연히 하나가 된다.
export function ResourceCardHeader({ title, badge, subtitle, reserveSubtitle, status }: ResourceCardHeaderProps) {
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0">{title}</div>
          {badge}
        </div>
        {status && <div className="relative shrink-0 text-right">{status}</div>}
      </div>
      {/* 제목 아래 쌓이는 12px 줄이다(12/18). 잘리면 힌트로 전체를 읽는다. */}
      {subtitle ? <Truncate as="p" text={subtitle} className="mt-intra type-caption-stack text-text-muted" />
        : reserveSubtitle && <div aria-hidden="true" className="mt-intra h-lh type-caption-stack" />}
    </div>
  );
}
