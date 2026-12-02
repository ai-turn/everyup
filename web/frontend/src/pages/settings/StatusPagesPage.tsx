import { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Globe, Plus } from 'lucide-react';
import { Button, EmptyState, List, ListRow, LoadErrorBanner, PageHeader } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { api, type StatusPageSummary } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { AdminOnly, useIsAdmin } from '../../contexts/AuthContext';

/** 새 페이지는 방문자에게 보이는 시간대를 관리자 브라우저의 시간대로 시작한다. */
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** 환경 설정 › 상태 페이지. 페이지가 하나면 목록을 건너뛰고 바로 편집기를 연다(목업 §3.2). */
export function StatusPagesPage() {
  const isAdmin = useIsAdmin();
  const navigate = useNavigate();
  const [pages, setPages] = useState<StatusPageSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  useBreadcrumb([{ label: '상태 페이지' }]);

  const load = useCallback(() => api.getStatusPages().then((list) => { setPages(list); setError(null); }).catch((e) => setError(getErrorMessage(e))), []);
  useEffect(() => {
    let alive = true;
    api.getStatusPages().then((list) => { if (alive) setPages(list); }).catch((e) => { if (alive) setError(getErrorMessage(e)); });
    return () => { alive = false; };
  }, []);

  const create = async () => {
    setCreating(true);
    try {
      const page = await api.createStatusPage({ timezone: browserZone() });
      navigate(`/settings/status-pages/${page.id}`);
    } catch (e) {
      toast.error(getErrorMessage(e));
      setCreating(false);
    }
  };

  if (error) return <LoadErrorBanner title="상태 페이지를 불러오지 못했습니다" message={error} onRetry={load} />;
  if (!pages) return <div className="h-40 animate-pulse rounded-lg bg-surface-hover" />;
  if (pages.length === 1) return <Navigate to={`/settings/status-pages/${pages[0].id}`} replace />;

  return (
    <div>
      <PageHeader title="상태 페이지" subtitle="모니터 상태와 90일 업타임을 로그인 없이 보는 공개 페이지입니다.">
        {pages.length > 0 && <AdminOnly><Button onClick={create} loading={creating}><Plus />새 상태 페이지</Button></AdminOnly>}
      </PageHeader>
      {pages.length === 0 ? (
        <EmptyState
          icon={Globe}
          title="상태 페이지가 없습니다"
          description="고객이나 동료에게 서비스 상태를 알리는 공개 페이지를 만듭니다. 어떤 모니터를 어떤 이름으로 보일지는 만든 뒤에 고릅니다."
          action={isAdmin ? { label: creating ? '만드는 중…' : '상태 페이지 만들기', onClick: create } : undefined}
        />
      ) : (
        <List label="상태 페이지">
          {pages.map((page) => (
            <ListRow
              key={page.id}
              to={`/settings/status-pages/${page.id}`}
              marker={<StatusShape tone={page.published ? 'healthy' : 'idle'} />}
              title={page.name}
              detail={<span className="font-mono text-xs">/status/{page.slug}</span>}
              trailing={`${page.published ? '공개' : '비공개'} · 모니터 ${page.monitorCount}개`}
            />
          ))}
        </List>
      )}
    </div>
  );
}
