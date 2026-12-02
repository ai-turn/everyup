import { useEffect, useState } from 'react';
import { ChevronRight, Globe } from 'lucide-react';
import { List, ListRow, LoadErrorBanner } from '../../../components/common';
import { api, type StatusPageSummary } from '../../../services/api';
import { SectionCard } from './SectionCard';

function summaryOf(pages: StatusPageSummary[] | null): string {
  if (!pages) return '불러오는 중…';
  if (pages.length === 0) return '아직 없습니다. 모니터 상태를 로그인 없이 보이는 공개 페이지를 만듭니다.';
  const published = pages.filter((p) => p.published);
  const first = published[0] ?? pages[0];
  return `공개 ${published.length}개${pages.length > published.length ? `, 비공개 ${pages.length - published.length}개` : ''} · /status/${first.slug}`;
}

/** 환경 설정의 요약 줄. 편집기는 크므로 하위 페이지(/settings/status-pages)에 둔다(목업 §3.1). */
export function StatusPagesSection() {
  const [pages, setPages] = useState<StatusPageSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let alive = true;
    // 조회 실패를 빈 목록(`아직 없습니다`)으로 보이지 않는다(DESIGN.md §2.8).
    api.getStatusPages().then((p) => { if (alive) setPages(p); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [reloadKey]);
  return (
    <section id="sec-status-pages" className="scroll-mt-4">
      <SectionCard title="상태 페이지">
        {failed ? (
          <LoadErrorBanner inline title="상태 페이지를 불러오지 못했습니다" onRetry={() => { setFailed(false); setReloadKey((k) => k + 1); }} />
        ) : (
          <List>
            <ListRow to="/settings/status-pages" marker={<Globe className="text-text-muted" />} title="상태 페이지" detail={summaryOf(pages)} trailing={<ChevronRight className="text-text-faint" />} />
          </List>
        )}
      </SectionCard>
    </section>
  );
}
