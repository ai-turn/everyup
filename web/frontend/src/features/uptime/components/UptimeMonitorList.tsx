import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { toast } from 'react-hot-toast';
import { useLocation } from 'react-router-dom';
import {
  Button, ConfirmDialog, EmptyState, FilterChips, ListToolbar, ListViewToggle, SearchInput,
} from '../../../components/common';
import { useHeldRows } from '../../../hooks/useHeldRows';
import { useListSearch } from '../../../hooks/useListSearch';
import { useListView } from '../../../hooks/useListView';
import { api, type UptimeMonitor } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { returnToWithQuery } from '../../../utils/listReturnTo';
import { readLatest } from '../../../utils/readLatest';
import { monitorInput } from '../monitorInput';
import { matchesMonitorSearch } from '../monitorKind';
import { UPTIME_STATE_LIGHT, UPTIME_STATE_MARK, uptimeState, type UptimeState } from '../uptimeState';
import { UptimeTargets } from './UptimeTargets';
import { Activity, Pause, Play, Trash2 } from 'lucide-react';

const STATUS_FILTERS: UptimeState[] = ['down', 'up', 'maintenance', 'waiting', 'paused'];
/** 장애가 난 모니터부터 나온다. */
const STATE_ORDER: Record<UptimeState, number> = { down: 0, waiting: 1, maintenance: 2, up: 3, paused: 4 };
const INSPECT = ['inspect'] as const;
const parseStatus = (value: string | null): UptimeState | null =>
  STATUS_FILTERS.includes(value as UptimeState) ? value as UptimeState : null;

/** 걸러서 빈 목록의 제목. 무엇으로 걸렀는지(검색어·상태)를 그대로 말한다. */
function filteredEmptyTitle(query: string, status: UptimeState | null): string {
  const state = status ? UPTIME_STATE_LIGHT[status][1] : null;
  if (!query.trim()) return state ? `${state} 상태인 모니터가 없습니다` : '모니터가 없습니다';
  return `‘${query.trim()}’에 맞는 ${state ? `${state} 상태 ` : ''}모니터가 없습니다`;
}

/** 고른 모니터의 일괄 작업 줄(카드·표 보기 같음). 진행 중인 동작의 버튼만 돈다(이전에는 무엇을 눌러도 일시정지 버튼이 돌았다). */
function BulkBar({ barRef, count, verb, disabled, canPause, canResume, onPause, onResume, onDelete, onClear }: {
  barRef: RefObject<HTMLDivElement | null>;
  count: number;
  verb: string | null;
  disabled: boolean;
  canPause: boolean;
  canResume: boolean;
  onPause: () => void;
  onResume: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const busy = (action: string) => disabled && verb !== action;
  return (
    <div ref={barRef} role="region" aria-label="선택한 모니터 작업" className="sticky bottom-[calc(var(--bottom-nav)+1rem)] z-raised flex flex-wrap items-center gap-2 rounded-card surface-float px-5 py-2 lg:bottom-4">
      <p className="mr-auto type-body text-text"><span className="font-medium tabular-nums">{count}</span>개 선택</p>
      <Button size="sm" variant="secondary" disabled={busy('일시정지') || !canPause} loading={verb === '일시정지'} onClick={onPause}>
        <Pause />일시정지
      </Button>
      <Button size="sm" variant="secondary" disabled={busy('재개') || !canResume} loading={verb === '재개'} onClick={onResume}>
        <Play />재개
      </Button>
      <Button size="sm" variant="destructive" disabled={busy('삭제')} loading={verb === '삭제'} onClick={onDelete}>
        <Trash2 />삭제
      </Button>
      {/* 줄 끝의 글자 버튼은 여백만큼 바깥으로 내어 글자가 상자 안쪽 끝에 맞는다. */}
      <Button size="sm" variant="ghost" className="-me-3" disabled={verb !== null} onClick={onClear}>선택 해제</Button>
    </div>
  );
}

/**
 * 서버 업타임 탭의 모니터 목록: 검색, 상태 필터, 보기 전환, 선택과 일괄 작업, 최근 체크.
 * 모니터는 서버 상세가 불러온 것을 받는다. 목록은 따로 불러오거나 갱신하지 않고, 변경한 뒤에는 onChanged로 서버 상세가 다시 불러온다.
 * 추가 버튼은 탭이 그린다. 탭은 모니터가 둘 이상일 때만 이 목록을 보인다.
 */
export function UptimeMonitorList({ monitors, hrefFor, renderControls, controlsBesideSearch = false, onChanged, stale = false, onDeleted, searchLabel }: {
  monitors: UptimeMonitor[];
  hrefFor: (monitor: UptimeMonitor) => string;
  /** 보기 전환을 그릴 자리 */
  renderControls: (controls: { viewToggle: ReactNode }) => ReactNode;
  /** 그린 조작을 검색 오른쪽에 같은 줄로 둔다(휴대폰). 아니면 목록 위(탭 줄의 조작 자리로 옮기는 포털)다. */
  controlsBesideSearch?: boolean;
  /** 변경한 뒤. 약속을 돌려주면 끝날 때까지 조작을 막아 둔다(옛 값으로 다시 누르지 않게). */
  onChanged: () => void | Promise<void>;
  /**
   * 받은 모니터가 이전에 불러온 것이다(다시 불러오지 못했다). 행을 확인 불가로 두고 조작을 막는다.
   * 이전 정보라는 안내와 다시 시도는 서버 머리말 아래의 안내 하나가 맡는다.
   */
  stale?: boolean;
  /** 일괄 삭제에 성공한 모니터. 부모가 다시 불러오기 전에 이전 목록에서 뺀다(다시 불러오기가 실패해도 다시 보이지 않게). */
  onDeleted?: (ids: string[]) => void;
  /** 검색창의 안내 문구이자 접근 가능한 이름 */
  searchLabel: string;
}) {
  // 필터를 바꾸면 열려 있던 모니터 패널(inspect)을 닫는다. 선택된 탭을 다시 눌러 첫 화면으로 가면 검색창이 주소를 따른다.
  const { params: searchParams, query, search: normalizedQuery, setQuery, setParam, clearFilters } = useListSearch(INSPECT);
  const location = useLocation();
  const status = parseStatus(searchParams.get('status'));
  const { view, setView } = useListView();
  const setStatus = (value: UptimeState | null) => setParam('status', value);
  const returnTo = returnToWithQuery(location.pathname, searchParams, query);
  const headingId = useId();
  const [changingMonitor, setChangingMonitor] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // 진행 중인 일괄 작업의 동작. 그 버튼에만 스피너를 둔다(이전에는 무엇을 눌러도 일시정지 버튼이 돌았다).
  const [bulkVerb, setBulkVerb] = useState<string | null>(null);
  const bulkWorking = bulkVerb !== null;
  const listRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const afterChange = async () => { await onChanged(); };
  // 서버 상세에서 화살표 키로 탭을 지나가면 언마운트될 수 있다. 그 뒤에 끝난 작업은 상태를 건드리지 않는다.
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // 상태 칩의 개수는 검색어를 따르고 상태 선택은 따르지 않는다(서버 목록과 같다).
  const searchedMonitors = useMemo(() => monitors.filter((monitor) => matchesMonitorSearch(monitor, normalizedQuery)), [monitors, normalizedQuery]);
  // 여기서 일시정지하거나 재개한 모니터는 바꾸기 전 상태의 자리에 남는다.
  const { hold, place } = useHeldRows<UptimeMonitor>(JSON.stringify([status, normalizedQuery]));
  const filteredMonitors = useMemo(() => {
    const placed = (monitor: UptimeMonitor) => uptimeState(place(monitor));
    return searchedMonitors.filter((monitor) => !status || placed(monitor) === status).sort((a, b) => STATE_ORDER[placed(a)] - STATE_ORDER[placed(b)]);
  }, [searchedMonitors, status, place]);
  // 검색·필터로 가려진 대상은 일괄 작업에서 빠진다 — 보이지 않는 것을 지우지 않게.
  const selectedMonitors = filteredMonitors.filter((monitor) => selected.has(monitor.id));
  const visibleSelection = new Set(selectedMonitors.map((monitor) => monitor.id));
  const select = (ids: string[], checked: boolean) => setSelected((current) => {
    const next = new Set(current);
    ids.forEach((id) => { if (checked) next.add(id); else next.delete(id); });
    return next;
  });

  // 목록의 모니터는 최대 한 주기 전의 것이다. 요청은 다시 읽은 모니터로 만들어 그 사이의 수정이나 이동을 되돌리지 않는다.
  const updateActive = async (monitor: UptimeMonitor, isActive: boolean) => {
    const latest = await readLatest(() => api.getUptimeMonitor(monitor.id), isActive ? '재개' : '일시정지');
    return api.updateUptimeMonitor(monitor.id, monitorInput(latest, { isActive }));
  };

  const setActive = async (monitor: UptimeMonitor) => {
    if (changingMonitor) return;
    hold([monitor]);
    setChangingMonitor(monitor.id);
    try {
      await updateActive(monitor, !monitor.isActive);
      toast.success(`${monitor.name} 모니터를 ${monitor.isActive ? '일시정지' : '재개'}했습니다`);
      await afterChange();
    } catch (cause) {
      toast.error(`모니터를 ${monitor.isActive ? '일시정지하지' : '재개하지'} 못했습니다. ${getErrorMessage(cause)}`);
    } finally {
      if (alive.current) setChangingMonitor(null);
    }
  };

  // ponytail: 대상마다 기존 API를 한꺼번에 부른다 — 수십 개 단위가 흔해지면 일괄 엔드포인트로.
  const runBulk = async (targets: UptimeMonitor[], run: (monitor: UptimeMonitor) => Promise<unknown>, verb: string, done?: (ids: string[]) => void) => {
    setBulkVerb(verb);
    if (verb !== '삭제') hold(targets);
    const results = await Promise.allSettled(targets.map(run));
    const failed = targets.filter((_, index) => results[index].status === 'rejected').map((monitor) => monitor.id);
    const firstError = results.find((result) => result.status === 'rejected')?.reason;
    if (failed.length > 0) toast.error(`모니터 ${failed.length}개를 ${verb}하지 못했습니다. ${getErrorMessage(firstError)}`);
    const succeeded = targets.filter((_, index) => results[index].status === 'fulfilled').map((monitor) => monitor.id);
    const only = succeeded.length === 1 && targets.find((monitor) => monitor.id === succeeded[0]);
    if (succeeded.length > 0) toast.success(`${only ? `${only.name} 모니터를` : `모니터 ${succeeded.length}개를`} ${verb}했습니다`);
    done?.(succeeded);
    // 다시 불러온 결과가 반영된 뒤에 조작을 풀어 옛 상태로 다시 누르지 않게 한다.
    try {
      await afterChange();
      // 실패한 것만 선택에 남겨 다시 시도할 수 있게 한다.
      if (alive.current) {
        if (failed.length === 0) keepFocusInList();
        setSelected(new Set(failed));
      }
    } finally {
      if (alive.current) setBulkVerb(null);
    }
  };
  // 선택이 비면 작업 줄이 누른 버튼과 함께 사라진다. 포커스가 그 줄에 있었으면 목록의 첫 체크 상자(없으면 목록)로 옮긴다.
  const keepFocusInList = () => {
    if (!barRef.current?.contains(document.activeElement)) return;
    requestAnimationFrame(() => {
      const target = listRef.current?.querySelector<HTMLElement>('input[type="checkbox"]') ?? listRef.current;
      if (target && !target.matches('input')) target.tabIndex = -1;
      target?.focus();
    });
  };
  const toPause = selectedMonitors.filter((monitor) => monitor.isActive);
  const toResume = selectedMonitors.filter((monitor) => !monitor.isActive);
  const bulkDisabled = bulkWorking || stale || changingMonitor !== null;

  const empty = filteredMonitors.length === 0;
  const hasTargets = monitors.length > 0;

  const controls = renderControls({ viewToggle: hasTargets ? <ListViewToggle view={view} onChange={setView} /> : null });
  const search = <SearchInput value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery('')} resultCount={filteredMonitors.length} placeholder={searchLabel} aria-label={searchLabel} />;
  const counts = Object.fromEntries(STATUS_FILTERS.map((key) => [key, searchedMonitors.filter((monitor) => uptimeState(monitor) === key).length])) as Record<UptimeState, number>;

  return (
    // 툴바 → 목록 → 선택 작업 줄의 간격(group)은 이 묶음이 갖는다. 작업 줄은 자기 바깥 여백을 두지 않는다(§3.7 S5).
    <div className="page-stack">
      {!controlsBesideSearch && controls}

      {/* 상태 요약은 필터라 검색 옆에 둔다(DESIGN.md §4.5 규칙 2). 따로 한 줄이면 두 줄 모두 오른쪽 60%가 비었다. */}
      <ListToolbar search={controlsBesideSearch
        ? <div className="flex items-center gap-2"><div className="min-w-0 flex-1">{search}</div>{controls}</div>
        : search}>
        {/* 칩을 누르면 그 상태만 본다(다시 누르면 해제). 0건이면 같은 모양을 흐리게 그린다(DESIGN.md §5.4). */}
        {!stale && hasTargets && (
          <FilterChips ariaLabel="상태 필터" value={status} onChange={setStatus}
            // 점검 중은 그런 모니터가 있을 때만 칩으로 둔다(평소에는 늘 0이다).
            options={STATUS_FILTERS.filter((key) => key !== 'maintenance' || counts.maintenance > 0 || status === key).map((key) => {
              const [tone, label] = UPTIME_STATE_LIGHT[key];
              return { value: key, label, count: counts[key], tone, mark: UPTIME_STATE_MARK[key] };
            })} />
        )}
      </ListToolbar>

      {/* 대상이 있으면 검색·필터로 비어도 목록 제목 줄(보기 전환)은 남는다 — 빈 결과에서도 보기를 바꿀 수 있게. */}
      {hasTargets && (
        <section ref={listRef} aria-labelledby={headingId} className={selectedMonitors.length > 0 ? '[&_:is(a,button,input,[tabindex])]:scroll-mb-48 lg:[&_:is(a,button,input,[tabindex])]:scroll-mb-28' : undefined}>
          <h2 id={headingId} className="sr-only">업타임 모니터</h2>
          {/* 걸러서 비었으면 무엇으로 걸렀는지 말하고, 검색어와 상태 필터를 함께 지우는 `필터 해제`를 둔다(DESIGN.md §2.7). */}
          {empty ? (!stale && (
            <EmptyState icon={Activity} title={filteredEmptyTitle(query, status)} description="검색어나 상태를 바꾸거나 필터를 해제하세요.">
              <Button variant="secondary" onClick={() => clearFilters(['status'])}>필터 해제</Button>
            </EmptyState>)
          ) : <UptimeTargets view={view} monitors={filteredMonitors} error={stale} hrefFor={hrefFor}
            returnTo={returnTo} loading={bulkWorking} changingMonitor={changingMonitor} onSetActive={(monitor) => void setActive(monitor)}
            selected={visibleSelection} onSelect={select} />}
        </section>
      )}

      {/* 목록 뒤에서 화면 아래에 붙는다. 목록 위에 두면 체크하는 순간 목록이 한 줄 밀려 누르던 체크 상자가 달아났다. */}
      {selectedMonitors.length > 0 && (
        <BulkBar barRef={barRef} count={selectedMonitors.length} verb={bulkVerb} disabled={bulkDisabled}
          canPause={toPause.length > 0} canResume={toResume.length > 0}
          onPause={() => void runBulk(toPause, (monitor) => updateActive(monitor, false), '일시정지')}
          onResume={() => void runBulk(toResume, (monitor) => updateActive(monitor, true), '재개')}
          onDelete={() => setConfirmingDelete(true)}
          onClear={() => { keepFocusInList(); setSelected(new Set()); }} />
      )}

      <ConfirmDialog
        isOpen={confirmingDelete}
        onClose={() => setConfirmingDelete(false)}
        onConfirm={() => { setConfirmingDelete(false); void runBulk(selectedMonitors, (monitor) => api.deleteUptimeMonitor(monitor.id), '삭제', onDeleted); }}
        title={`모니터 ${selectedMonitors.length}개를 삭제할까요?`}
        message={<>
          <strong className="font-medium text-text wrap-anywhere">{selectedMonitors.slice(0, 3).map((monitor) => monitor.name).join(', ')}</strong>
          {selectedMonitors.length > 3 && ` 외 ${selectedMonitors.length - 3}개`}. 체크 기록과 장애 이력, 각 모니터만 대상으로 하는 알림 규칙도 함께 삭제됩니다. 되돌릴 수 없습니다.
        </>}
        confirmLabel="모니터 삭제"
        isProcessing={bulkWorking}
      />
    </div>
  );
}
