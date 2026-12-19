import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import {
  Button, CELL_SECONDARY, ConfirmDialog, EmptyState, FOLD_ABOVE, LoadErrorBanner, OverflowMenu, PageHeader, ResourceTable, ResourceTableSkeleton,
  FilterChips, Truncate, type ResourceColumn,
} from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { api, type MaintenanceInput, type MaintenanceWindow, type Server, type UptimeMonitor } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { MaintenanceDialog, type DialogMode } from './MaintenanceDialog';
import { draftOf, maintenanceTabs, PAST_DAYS, type KnownTargets, type MaintenanceTab as Tab } from './maintenanceDraft';
import { scheduleLabel, stateLine, targetLines } from './maintenanceText';
import { CalendarClock, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { AdminOnly, useAuth } from '../../contexts/AuthContext';

const EMPTY: Record<Tab, string> = {
  upcoming: '예정된 점검이 없습니다',
  active: '진행 중인 점검이 없습니다',
  past: `지난 ${PAST_DAYS}일 동안 끝난 점검이 없습니다`,
};

/** 삭제 확인 본문의 첫 문장: 무엇이 지금 없어지는가. */
const DELETE_LEAD: Record<MaintenanceWindow['state'], string> = {
  active: '진행 중인 점검이 지금 끝납니다. ',
  upcoming: '앞으로 예정된 점검이 모두 없어집니다. ',
  past: '',
};

type DialogState = { initial: MaintenanceInput; mode: DialogMode; editing?: MaintenanceWindow } | null;
/** 추가 창의 대상 목록. undefined = 불러오는 중, null = 실패. 점검 목록과 따로 받는다: 대상 목록이 실패해도 점검 목록은 보인다. */
type Targets = { servers: Server[]; monitors: UptimeMonitor[] } | null | undefined;

/** 환경 설정 › 점검 시간(목업 §2.1). 예정·진행 중·지난 30일 탭과 표, 추가·수정 창. 지난 점검은 수정 대신 `다시 만들기`다. */
export function MaintenancePage() {
  useBreadcrumb([{ label: '점검 시간' }]);
  const { isAdmin } = useAuth();
  const [params, setParams] = useSearchParams();
  const [windows, setWindows] = useState<MaintenanceWindow[] | null>(null);
  const [targets, setTargets] = useState<Targets>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [deleting, setDeleting] = useState<MaintenanceWindow | null>(null);
  const [processing, setProcessing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setWindows((await api.getMaintenanceWindows()) ?? []);
      setError(null);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, []);
  const loadTargets = useCallback(async () => {
    setTargets(undefined);
    try {
      const [servers, monitors] = await Promise.all([api.getServers({ includeDocker: true }), api.getUptimeMonitors()]);
      setTargets({ servers: servers ?? [], monitors: monitors ?? [] });
    } catch {
      setTargets(null);
    }
  }, []);
  useEffect(() => { void load(); void loadTargets(); }, [load, loadTargets]);

  const tabs = useMemo(() => maintenanceTabs(windows ?? []), [windows]);
  // 처음에는 진행 중인 점검이 있으면 그 탭, 없으면 예정이다.
  const current: Tab = tab ?? (tabs.active.length > 0 ? 'active' : 'upcoming');
  // 저장한 점검에 남은 삭제된 대상은 창을 열 때 뺀다(maintenanceDraft.draftOf).
  const known: KnownTargets = useMemo(() => targets ? {
    serverIds: new Set(targets.servers.map((server) => server.id)),
    monitorIds: new Set(targets.monitors.map((monitor) => monitor.id)),
  } : null, [targets]);
  const openEdit = useCallback((w: MaintenanceWindow) => setDialog({ initial: draftOf(w, false, known), mode: 'edit', editing: w }), [known]);

  // 모니터 상세의 `수정`이 `?edit=<id>`로 연다. 열 수 없으면 까닭을 알린다(말없이 목록만 보이면 링크가 고장 난 것으로 읽혔다).
  const editId = params.get('edit');
  useEffect(() => {
    if (!editId || !windows || targets === undefined) return;
    const target = windows.find((w) => w.id === editId);
    if (!target) toast.error('점검을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.');
    else if (target.state === 'past') toast.error('이미 끝난 점검이라 수정할 수 없습니다. 지난 탭의 더보기에서 다시 만드세요.');
    else openEdit(target);
    setParams((next) => { next.delete('edit'); return next; }, { replace: true });
  }, [editId, windows, targets, openEdit, setParams]);

  const save = async (input: MaintenanceInput) => {
    if (dialog?.editing) await api.updateMaintenanceWindow(dialog.editing.id, input);
    else await api.createMaintenanceWindow(input);
    toast.success(dialog?.editing ? '점검을 저장했습니다' : '점검을 추가했습니다');
    await load();
  };

  const remove = async () => {
    if (!deleting) return;
    setProcessing(true);
    try {
      await api.deleteMaintenanceWindow(deleting.id);
      toast.success('점검을 삭제했습니다');
      setDeleting(null);
      await load();
    } catch (cause) {
      toast.error(getErrorMessage(cause));
    } finally {
      setProcessing(false);
    }
  };

  const openAdd = () => setDialog({ initial: draftOf(), mode: 'add' });

  const columns: ResourceColumn<MaintenanceWindow>[] = [
    {
      key: 'name', label: '점검', render: (w) => (
        <div className="flex min-w-0 items-start gap-3">
          {/* 상태 모양은 첫 줄(20px)의 가운데에 선다(DESIGN.md §3.7). */}
          <span className="flex h-5 shrink-0 items-center">
            {/* 점검 중은 90일 띠의 점검 칸과 같은 빗금 네모, 지난 점검은 같은 모양을 흐리게, 예정은 기다리는 것이라 대기 점선이다. */}
            <StatusShape tone="idle" mark={w.state === 'upcoming' ? undefined : 'maintenance'} muted={w.state === 'past'}
              label={w.state === 'active' ? '점검 중' : w.state === 'upcoming' ? '예정' : '지남'} />
          </span>
          <div className="min-w-0">
            {/* 이름은 행의 주인공이라 자르지 않고 줄을 바꾼다. */}
            <p className="wrap-anywhere type-label text-text">{w.name}</p>
            <p className={`${CELL_SECONDARY} tabular-nums text-text-muted`}>{stateLine(w)}</p>
            {/* 좁으면 숨는 열의 값은 이름 아래로 접는다(DESIGN.md §4.5). */}
            <Truncate as="p" text={targetLines(w)[0]} className={`${FOLD_ABOVE['@2xl']} ${CELL_SECONDARY} text-text-muted`} />
            <p className={`${FOLD_ABOVE['@lg']} ${CELL_SECONDARY} tabular-nums text-text-muted`}>{scheduleLabel(w)}</p>
            {w.suppressAlerts && <p className={`${FOLD_ABOVE['@3xl']} ${CELL_SECONDARY} text-text-muted`}>알림 끔</p>}
          </div>
        </div>
      ),
    },
    {
      key: 'targets', label: '대상', hideBelow: '@2xl', render: (w) => {
        const [names, count] = targetLines(w);
        return <div className="min-w-0"><Truncate as="p" text={names} className="text-text" /><p className={`${CELL_SECONDARY} text-text-muted`}>{count}</p></div>;
      },
    },
    {
      key: 'schedule', label: '일정', hideBelow: '@lg', render: (w) => (
        <div className="min-w-0"><p className="tabular-nums text-text">{scheduleLabel(w)}</p><p className={`${CELL_SECONDARY} text-text-muted`}>{w.repeat === 'once' ? '한 번' : '반복'}</p></div>
      ),
    },
    { key: 'alerts', label: '알림', className: 'w-16', hideBelow: '@3xl', render: (w) => <span className="text-text-muted">{w.suppressAlerts ? '끔' : '보냄'}</span> },
    // 읽기 전용 계정에게는 더보기가 없으므로 열도 두지 않는다(빈 열과 `작업` 머리글만 남았다).
    ...(isAdmin ? [{
      key: 'actions', label: <span className="sr-only">작업</span>, className: 'w-16', align: 'right' as const, render: (w: MaintenanceWindow) => (
        <OverflowMenu label={`${w.name} 더보기`} items={[
          w.state === 'past'
            ? { label: '다시 만들기', icon: Copy, onSelect: () => setDialog({ initial: draftOf(w, true, known), mode: 'recreate' }) }
            : { label: '수정', icon: Pencil, onSelect: () => openEdit(w) },
          { label: '삭제', icon: Trash2, danger: true, onSelect: () => setDeleting(w) },
        ]} />
      ),
    }] : []),
  ];

  const rows = tabs[current];
  return (
    <div className="page-stack">
      {/* 주 버튼은 다른 목록 화면(서버·사용자·API 토큰)처럼 제목 줄에 선다(compactActions). 설명 줄 아래에 두면 혼자 떠 있었다. */}
      {/* 다른 설정 목록(사용자·API 토큰·감사 로그)처럼 제목 옆에 개수를 둔다: 예정·진행 중·지난 30일을 합친 수다. */}
      <PageHeader title="점검 시간" count={windows?.length ?? null} compactActions>
        <AdminOnly><Button onClick={openAdd} disabled={!windows}><Plus />점검 추가</Button></AdminOnly>
      </PageHeader>
      {error && <LoadErrorBanner title="점검 시간을 불러오지 못했습니다" message={error} onRetry={() => void load()} retrying={loading} />}
      {windows && (
        <div className="space-y-heading">
          {/* 상태로 목록을 나누는 줄은 서버 목록과 같은 밑줄 탭이다(DESIGN.md §4.1 FilterChips). 세그먼트는 값 하나를 고르는 설정에만 쓴다.
              개수는 흐린 숫자라 기간이 든 이름 `지난 30일 1`은 숫자가 기간에 붙어 읽혔다. 기간은 빈 상태 문장이 말한다. */}
          <div className="border-b border-border">
            <FilterChips variant="tabs" ariaLabel="점검 구분" value={current} onChange={(next) => next && setTab(next)} options={[
              { value: 'upcoming', label: '예정', count: tabs.upcoming.length },
              { value: 'active', label: '진행 중', count: tabs.active.length },
              { value: 'past', label: '지난 점검', count: tabs.past.length },
            ]} />
          </div>
          {rows.length === 0
            ? <EmptyState icon={CalendarClock} title={EMPTY[current]} headingLevel="h2"
                action={isAdmin && current !== 'past' ? { label: '점검 추가', icon: Plus, onClick: openAdd } : undefined} />
            : <ResourceTable ariaLabel="점검 시간" rows={rows} rowKey={(w) => w.id} columns={columns} />}
        </div>
      )}
      {!windows && !error && <ResourceTableSkeleton label="점검 시간" />}

      {dialog && <MaintenanceDialog initial={dialog.initial} mode={dialog.mode} targets={targets} onRetryTargets={() => void loadTargets()}
        onClose={() => setDialog(null)} onSave={save} />}
      <ConfirmDialog
        isOpen={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void remove()}
        title={`${deleting?.name ?? ''} 점검을 삭제할까요?`}
        message={`${deleting ? DELETE_LEAD[deleting.state] : ''}되돌릴 수 없습니다. 지난 점검 시간의 체크는 계속 업타임에 세지 않습니다.`}
        confirmLabel="점검 삭제"
        isProcessing={processing}
      />
    </div>
  );
}
