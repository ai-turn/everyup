import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Button, ConfirmDialog, EmptyState, FOLD_ABOVE, LoadErrorBanner, OverflowMenu, PageHeader, ResourceTable, SegmentedControl, Tooltip, type ResourceColumn } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { api, type MaintenanceInput, type MaintenanceWindow, type Server, type UptimeMonitor } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { MaintenanceDialog } from './MaintenanceDialog';
import { draftOf, maintenanceTabs, PAST_DAYS, type MaintenanceTab as Tab } from './maintenanceDraft';
import { scheduleLabel, stateLine, targetLines } from './maintenanceText';
import { CalendarClock, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { AdminOnly } from '../../contexts/AuthContext';

const EMPTY: Record<Tab, string> = {
  upcoming: '예정된 점검이 없습니다',
  active: '진행 중인 점검이 없습니다',
  past: `지난 ${PAST_DAYS}일 동안 끝난 점검이 없습니다`,
};

type DialogState = { initial: MaintenanceInput; editing?: MaintenanceWindow } | null;

/** 환경 설정 › 점검 시간(목업 §2.1). 예정·진행 중·지난 30일 탭과 표, 추가·수정 창. 지난 점검은 수정 대신 `다시 만들기`다. */
export function MaintenancePage() {
  useBreadcrumb([{ label: '점검 시간' }]);
  const [params, setParams] = useSearchParams();
  const [windows, setWindows] = useState<MaintenanceWindow[] | null>(null);
  const [servers, setServers] = useState<Server[]>([]);
  const [monitors, setMonitors] = useState<UptimeMonitor[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [deleting, setDeleting] = useState<MaintenanceWindow | null>(null);
  const [processing, setProcessing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, serverList, monitorList] = await Promise.all([api.getMaintenanceWindows(), api.getServers({ includeDocker: true }), api.getUptimeMonitors()]);
      setWindows(list ?? []);
      setServers(serverList ?? []);
      setMonitors(monitorList ?? []);
      setError(null);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const tabs = useMemo(() => maintenanceTabs(windows ?? []), [windows]);
  // 처음에는 진행 중인 점검이 있으면 그 탭, 없으면 예정이다.
  const current: Tab = tab ?? (tabs.active.length > 0 ? 'active' : 'upcoming');

  // 모니터 상세의 `수정`이 `?edit=<id>`로 연다. 지난 점검이면 수정할 수 없어 목록만 보인다.
  const editId = params.get('edit');
  useEffect(() => {
    if (!editId || !windows) return;
    const target = windows.find((w) => w.id === editId);
    if (target && target.state !== 'past') setDialog({ initial: draftOf(target), editing: target });
    setParams((next) => { next.delete('edit'); return next; }, { replace: true });
  }, [editId, windows, setParams]);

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

  const columns: ResourceColumn<MaintenanceWindow>[] = [
    {
      key: 'name', label: '점검', render: (w) => (
        <div className="flex min-w-0 items-start gap-2">
          <span className={`mt-1 inline-flex shrink-0 ${w.state === 'active' ? 'animate-pulse' : ''}`}>
            <StatusShape tone="idle" label={w.state === 'active' ? '점검 중' : w.state === 'upcoming' ? '예정' : '지남'} />
          </span>
          <div className="min-w-0">
            <Tooltip content={w.name}><p className="truncate type-label text-text">{w.name}</p></Tooltip>
            <p className="truncate type-caption tabular-nums text-text-muted">{stateLine(w)}</p>
            {/* 좁으면 대상 열이 숨으므로 이름 아래로 접는다(DESIGN.md §4.5). */}
            <p className={`${FOLD_ABOVE['@2xl']} truncate type-caption text-text-faint`}>{targetLines(w)[0]}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'targets', label: '대상', hideBelow: '@2xl', render: (w) => {
        const [names, count] = targetLines(w);
        return <div className="min-w-0"><Tooltip content={names}><p className="truncate text-text">{names}</p></Tooltip><p className="truncate type-caption text-text-muted">{count}</p></div>;
      },
    },
    {
      key: 'schedule', label: '일정', hideBelow: '@lg', render: (w) => (
        <div className="min-w-0"><p className="truncate tabular-nums text-text">{scheduleLabel(w)}</p><p className="type-caption text-text-muted">{w.repeat === 'once' ? '한 번' : '반복'}</p></div>
      ),
    },
    { key: 'alerts', label: '알림', className: 'w-16', hideBelow: '@3xl', render: (w) => <span className="text-text-muted">{w.suppressAlerts ? '끔' : '보냄'}</span> },
    { key: 'status', label: '상태 페이지', className: 'w-24', hideBelow: '@3xl', render: (w) => <span className={w.showOnStatusPage ? 'text-text-muted' : 'text-text-faint'}>{w.showOnStatusPage ? '표시' : '숨김'}</span> },
    {
      key: 'actions', label: <span className="sr-only">작업</span>, className: 'w-20', align: 'right', render: (w) => (
        <OverflowMenu label={`${w.name} 더보기`} items={[
          w.state === 'past'
            ? { label: '다시 만들기', icon: Copy, onSelect: () => setDialog({ initial: draftOf(w, true) }) }
            : { label: '수정', icon: Pencil, onSelect: () => setDialog({ initial: draftOf(w), editing: w }) },
          { label: '삭제', icon: Trash2, danger: true, onSelect: () => setDeleting(w) },
        ]} />
      ),
    },
  ];

  const rows = tabs[current];
  return (
    <div>
      <PageHeader title="점검 시간" subtitle="점검 중에는 알림을 보내지 않고, 상태 페이지와 업타임 띠에 점검으로 표시합니다.">
        <AdminOnly><Button onClick={() => setDialog({ initial: draftOf() })} disabled={!windows}><Plus />점검 추가</Button></AdminOnly>
      </PageHeader>
      <div className="space-y-heading">
        {error && <LoadErrorBanner title="점검 시간을 불러오지 못했습니다" message={error} onRetry={() => void load()} retrying={loading} />}
        {windows && <>
          <SegmentedControl ariaLabel="점검 구분" value={current} onChange={setTab} options={[
            { value: 'upcoming', label: `예정 ${tabs.upcoming.length}` },
            { value: 'active', label: `진행 중 ${tabs.active.length}` },
            { value: 'past', label: `지난 ${PAST_DAYS}일 ${tabs.past.length}` },
          ]} />
          {rows.length === 0
            ? <EmptyState icon={CalendarClock} title={EMPTY[current]} description={current === 'past' ? undefined : '점검을 추가하면 그 시간에는 알림을 보내지 않고 업타임에 장애로 세지 않습니다.'} />
            : <ResourceTable ariaLabel="점검 시간" rows={rows} rowKey={(w) => w.id} columns={columns} />}
        </>}
        {!windows && !error && <div className="h-40 animate-pulse rounded-lg bg-surface-hover" />}
      </div>

      {dialog && <MaintenanceDialog initial={dialog.initial} editing={Boolean(dialog.editing)} servers={servers} monitors={monitors}
        onClose={() => setDialog(null)} onSave={save} />}
      <ConfirmDialog
        isOpen={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void remove()}
        title="점검을 삭제할까요?"
        message={<><strong className="break-all font-medium text-text">{deleting?.name}</strong>을 삭제합니다. 이미 지난 점검 시간의 체크는 계속 업타임에 세지 않습니다.</>}
        confirmLabel="삭제"
        isProcessing={processing}
      />
    </div>
  );
}
