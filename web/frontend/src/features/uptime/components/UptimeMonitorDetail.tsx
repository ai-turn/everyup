import { ackDetail, ackNote } from '../../incidents/ackText';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Button, ButtonLink, ConfirmDialog, EmptyState, FOLD_ABOVE, HEAD_CELL, HIDE_BELOW, LoadErrorBanner, NowBlock, OverflowMenu, SegmentedControl, StatusLight, Tooltip, type GlobalTimeRange, type OverflowMenuItem, type StatusMark, type StatusTone } from '../../../components/common';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { useHeldToken } from '../../../hooks/useHeldToken';
import { api, type Acknowledgement, type ActiveMaintenance, type MonitorMaintenance, type TimelineIncident, type UptimeMonitor, type UptimeMonitorInput, type UptimeMonitorMetric } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { readLatest, TargetGoneError } from '../../../utils/readLatest';
import { formatDate, formatDuration, formatFullDateTime, formatTableTime, hasDatedTimes } from '../../../utils/incidentFormat';
import { alertRulesPath } from '../../alerts/alertTarget';
import { TargetHeader } from '../../targets/TargetHeader';
import { useAlertThresholds } from '../../alerts/useAlertThresholds';
import { monitorInput } from '../monitorInput';
import { useUptimeMonitorDetail } from '../useUptimeMonitorDetail';
import { MonitorResponseTimeChart } from './MonitorResponseTimeChart';
import { incidentRange } from '../../incidents/incidentRange';
import type { ResponseFailure } from './ResponseTimeCard';
import { UptimeLatestCheck } from './UptimeLatestCheck';
import { UptimeMonitorDialog } from './UptimeMonitorDialog';
import { UptimeMonitorStatusBadge } from './UptimeMonitorStatusBadge';
import { UptimeOverview } from './UptimeOverview';
import { certWarnDaysOf, uptimeKpis } from '../uptimeKpis';
import { checkFailureText, withRawError } from '../uptimeState';
import { formatSeconds, MONITOR_TYPE_LABEL, monitorAddress } from '../monitorKind';
import { PushSignalSection } from './PushSignalSection';
import { maintenanceDayLines, rangeLabel, runsOnDate } from '../../maintenance/maintenanceText';
import { maintenanceEditPath } from '../../maintenance/maintenancePaths';
import { Bell, CircleAlert, LoaderCircle, Pause, Play, Trash2, X } from 'lucide-react';
import { ViewerLock } from '../../../components/common/ViewerLock';
import { AckControl } from '../../incidents/AckControl';
import { IncidentTimeline } from '../../incidents/IncidentTimeline';
import { IncidentFigures } from '../../incidents/IncidentFigures';
import { objectParticle, repeatStatus } from '../../incidents/ackText';

type ResponseRange = GlobalTimeRange;

const failureEvent = (failure: UptimeMonitorMetric): ResponseFailure => ({ at: Date.parse(failure.checkedAt), message: checkFailureText(failure) });

const HISTORY_ROWS = 10;
type HistoryFilter = 'all' | 'outage' | 'failure' | 'maintenance';
// 장애는 연속 실패가 기준을 넘은 구간, 실패는 장애로 이어지지 않은 한 번의 체크다. 이름이 그 차이를 말한다.
const HISTORY_FILTERS = [{ label: '전체', value: 'all' }, { label: '장애 구간', value: 'outage' }, { label: '실패한 체크', value: 'failure' }] as const;
// 점검 행이 있을 때만 `점검`을 더한다. 점검을 걸러 낼 길이 없어 점검이 장애처럼 읽혔다.
const MAINTENANCE_FILTER = { label: '점검', value: 'maintenance' } as const;

interface HistoryRow {
  key: string;
  at: string;
  kind: 'outage' | 'failure' | 'maintenance';
  active: boolean;
  durationSec?: number;
  message: string;
  /** 실패만. 문구 뒤의 원문 오류, 툴팁에서만 보인다. */
  detail?: string;
  /** 점검만. 점검 중 실패 수(업타임에 세지 않음). */
  note?: string;
  /** 장애만. 확인 열이 쓴다. */
  incident?: TimelineIncident;
}

// 장애(연속 실패가 기준을 넘은 구간), 장애로 이어지지 않은 실패 체크, 점검을 한 목록에 시간순으로.
// 점검이 같은 표에 있어 "그때 왜 응답이 없었나"를 한 표에서 답한다(목업 §2.4).
function historyRows(incidents: TimelineIncident[], failures: UptimeMonitorMetric[], maintenance: MonitorMaintenance[] = []): HistoryRow[] {
  return [
    ...maintenance.map((run): HistoryRow => ({
      key: `maintenance-${run.windowId}-${run.startsAt}`, at: run.startsAt, kind: 'maintenance', active: run.active,
      durationSec: run.active ? undefined : Math.round((Date.parse(run.endsAt) - Date.parse(run.startsAt)) / 1000), message: run.name,
      note: run.failures > 0 ? `점검 중 실패 ${run.failures}회, 업타임에 세지 않음` : undefined,
    })),
    ...incidents.map((incident): HistoryRow => ({
      key: `outage-${incident.startedAt}`, at: incident.startedAt, kind: 'outage', active: incident.active,
      durationSec: incident.durationSec, message: incident.message ?? '', incident,
    })),
    ...failures.map((failure): HistoryRow => ({
      key: `failure-${failure.id}`, at: failure.checkedAt, kind: 'failure', active: false,
      message: checkFailureText(failure), detail: failure.errorDetail,
    })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

const ROW_LIGHT = (row: HistoryRow): [StatusTone, string, StatusMark?] =>
  row.kind === 'maintenance' ? ['idle', row.active ? '점검 중' : '점검', 'maintenance']
    : row.kind === 'failure' ? ['warn', '실패한 체크'] : row.active ? ['error', '장애 진행 중'] : ['healthy', '장애 복구'];
const durationText = (row: HistoryRow) => row.durationSec !== undefined ? formatDuration(row.durationSec) : row.kind === 'maintenance' && row.active ? '진행 중' : '-';

// 90일 띠 아래, 같은 카드에 붙는다. 띠에서 날짜를 고르면 그날 이력만 남는다.
// rows가 null이면 조회에 실패한 것이다. 섹션을 지우면 "장애가 없는 모니터"와 구분되지 않으므로 제목은 남긴다.
function OutageHistory({ rows, selectedDate, onClearDate, onRetry, retrying, ackCell }: {
  rows: HistoryRow[] | null; selectedDate: string | null; onClearDate: () => void; onRetry: () => void; retrying: boolean;
  ackCell: (incident: TimelineIncident) => ReactNode;
}) {
  const headingId = useId();
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [expanded, setExpanded] = useState(false);
  const visible = (rows ?? []).filter((row) => (filter === 'all' || row.kind === filter)
    && (!selectedDate || new Date(row.at).toLocaleDateString('sv-SE') === selectedDate));
  const shown = expanded ? visible : visible.slice(0, HISTORY_ROWS);
  const hasMaintenance = (rows ?? []).some((row) => row.kind === 'maintenance');
  // 오늘이 아닌 행이 있으면 모든 행에 날짜를 붙인다(`오늘 20:16`, `11월 12일 14:02`). 시각과 날짜만 있는 칸이 섞였다.
  const dated = hasDatedTimes(shown.map((row) => row.at));
  return (
    // 이력 → 더 보기 8px. 표는 업타임 묶음 카드 밖, 바탕 위에 선다(DESIGN.md §4.14).
    <div className="space-y-label">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {/* 점검은 장애가 아니라 제목이 `이력`이다. */}
        <h3 id={headingId} className="type-section-title text-text">{hasMaintenance ? '이력' : '장애 이력'}</h3>
        {selectedDate && (
          // 누르면 이 버튼이 사라진다. 포커스는 날짜를 골랐던 90일 띠로 돌아간다.
          <Button size="sm" variant="ghost" aria-label={`${formatDate(selectedDate)} 선택 해제`}
            onClick={(event) => { const strip = event.currentTarget.closest('section')?.querySelector<HTMLElement>('[role="slider"]'); onClearDate(); strip?.focus(); }}>
            {formatDate(selectedDate)}<X />
          </Button>
        )}
        {rows && <div className="ml-auto"><SegmentedControl options={hasMaintenance ? [...HISTORY_FILTERS, MAINTENANCE_FILTER] : HISTORY_FILTERS} value={filter} onChange={setFilter} ariaLabel="장애 이력 구분" /></div>}
      </div>
      {!rows ? (
        <LoadErrorBanner inline title="장애 이력을 불러오지 못했습니다" onRetry={onRetry} retrying={retrying} />
      ) : rows.length === 0 ? (
        <div className="py-6 text-center type-control text-text-faint">최근 90일 동안 기록된 장애가 없습니다</div>
      ) : visible.length === 0 ? (
        <div className="py-6 text-center type-control text-text-faint">조건에 맞는 이력이 없습니다</div>
      ) : (
        // 가로 스크롤 대신 좁으면 지속 시간을 시각 아래로 접는다(DESIGN.md §4.5). 예전에는 min-w-2xl이라 휴대폰에서 표가 밀렸다.
        <div className="@container table-bleed">
          <table aria-labelledby={headingId} className="w-full table-fixed border-b border-border type-control">
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className={`w-28 @lg:w-32 ${HEAD_CELL}`}>상태</th>
                <th scope="col" className={`${dated ? 'w-24 @lg:w-36' : 'w-20 @lg:w-32'} ${HEAD_CELL}`}>시각</th>
                <th scope="col" className={`${HIDE_BELOW['@lg']} w-32 ${HEAD_CELL}`}>지속 시간</th>
                <th scope="col" className={HEAD_CELL}>메시지</th>
                <th scope="col" className={`${HIDE_BELOW['@lg']} w-40 ${HEAD_CELL}`}>확인</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const [tone, label, mark] = ROW_LIGHT(row);
                return (
                  <tr key={row.key} className="border-t border-border align-top">
                    <td className="px-4 cell"><StatusLight tone={tone} mark={mark} label={label} /></td>
                    <Tooltip content={formatFullDateTime(row.at)}><td className="px-4 cell tabular-nums text-text">
                      {formatTableTime(row.at, dated)}
                      {durationText(row) !== '-' && <p className={`${FOLD_ABOVE['@lg']} type-caption text-text-muted`}>{durationText(row)}</p>}
                    </td></Tooltip>
                    <td className={`${HIDE_BELOW['@lg']} px-4 cell tabular-nums text-text`}>{durationText(row)}</td>
                    {/* 메시지는 사람이 읽는 한국어 문장이라 고정폭으로 쓰지 않고, 자르지 않고 줄을 바꾼다. 원문 오류만 힌트로 본다. */}
                    {row.kind === 'maintenance' ? (
                      <td className="px-4 cell wrap-anywhere">
                        <span className="block text-text">{row.message}</span>
                        {row.note && <span className="block type-caption-stack text-text-muted">{row.note}</span>}
                      </td>
                    ) : (
                      <td className="px-4 cell wrap-anywhere text-text-muted">
                        {row.detail
                          ? <Tooltip content={withRawError(row.message, row.detail)} focusable><span>{row.message || '-'}</span></Tooltip>
                          : row.message || '-'}
                      </td>
                    )}
                    {/* 진행 중 장애는 확인 버튼, 확인된 장애는 누가·언제·어디서, 확인 없이 끝난 장애는 그렇다고 말한다(목업 §4). */}
                    <td className={`${HIDE_BELOW['@lg']} px-4 cell [&_button]:-my-1.5`}>
                      {row.incident ? ackCell(row.incident) : <span className="text-text-faint">-</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {visible.length > HISTORY_ROWS && (
        <Button size="sm" variant="ghost" className="-ml-3" onClick={() => setExpanded((value) => !value)}>
          {expanded ? '접기' : `${visible.length - HISTORY_ROWS}개 더 보기`}
        </Button>
      )}
    </div>
  );
}

/** 머리말 상태 줄의 점검: 지금 회차와 이름, 수정 링크, 알림을 끄는 점검이면 `알림 꺼짐`(목업 §2.4). */
function MaintenanceNote({ maintenance }: { maintenance: ActiveMaintenance }) {
  return <>
    <span>{rangeLabel(maintenance.startsAt, maintenance.endsAt)}, {maintenance.name}{' '}
      <Link to={maintenanceEditPath(maintenance.id)} className="text-text-muted link-underline">점검 수정</Link>
    </span>
    {maintenance.suppressAlerts && <span className="text-text-faint">알림 꺼짐</span>}
  </>;
}

// 확인 대상은 제목 아래에 따로 보이므로 접힌 속성에는 넣지 않는다.
function metaFields(monitor: UptimeMonitor) {
  if (monitor.type === 'push') {
    return [
      { label: '방식', value: MONITOR_TYPE_LABEL.push },
      { label: '작업 주기', value: formatSeconds(monitor.interval) },
      { label: '유예 시간', value: monitor.gracePeriod ? formatSeconds(monitor.gracePeriod) : '없음' },
    ];
  }
  return [
    { label: '방식', value: MONITOR_TYPE_LABEL[monitor.type] },
    { label: '확인 주기', value: formatSeconds(monitor.interval) },
    ...(monitor.type === 'http' ? [{ label: '기대 상태 코드', value: <span className="tabular-nums">{monitor.expectedStatus}</span> }] : []),
  ];
}

// 일시정지/재개 — 상태에 따라 아이콘·라벨이 바뀐다. 상태 바로 옆에 둔다(DESIGN.md §4.1, 상태 전환은 meta 줄).
function ActiveToggleButton({ active, disabled, loading, onClick }: { active: boolean; disabled: boolean; loading: boolean; onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" disabled={disabled} loading={loading} onClick={onClick}>
      {active ? <Pause /> : <Play />}
      {active ? '일시정지' : '재개'}
    </Button>
  );
}

/** 업타임 모니터 하나의 페이지 본문(DESIGN.md §4.7 대상 상세). 머리말은 다른 대상과 같은 TargetHeader다. */
export function UptimeMonitorDetail({ monitorId, crumbs, back, refresh: pageRefresh, range, onRangeChange, notice, onDeleted, menuItems = [], onChanged, refreshToken = 0, autoRefresh = true }: {
  monitorId: string;
  /** 위 단계(서버). 모니터 이름이 이 뒤에 붙는다. */
  crumbs: { label: string; to: string }[];
  /** 좁은 화면의 복귀 링크. 목록에서 열었으면 그 목록이다. */
  back?: { label: string; to: string };
  /** 머리말의 갱신 상태(서버 데이터와 이 모니터의 데이터를 함께 다시 불러온다) */
  refresh: Parameters<typeof TargetHeader>[0]['refresh'];
  range?: ResponseRange;
  onRangeChange: (range: ResponseRange) => void;
  /** 머리말 바로 아래의 안내(서버 데이터를 불러오지 못했을 때의 배너) */
  notice?: ReactNode;
  /** 삭제가 끝난 뒤 */
  onDeleted: () => void;
  /** 알림 규칙 옆 더보기에서 삭제 앞에 놓을 조작(예: 다른 서버로 옮기기) */
  menuItems?: OverflowMenuItem[];
  /** 일시정지나 수정으로 모니터가 바뀐 뒤. 서버 데이터를 다시 불러온다. */
  onChanged?: () => void | Promise<void>;
  /** 머리말의 새로고침을 누를 때마다 바뀐다. 바뀌면(마운트 때는 제외) 이 모니터의 데이터를 다시 불러온다. */
  refreshToken?: number;
  /** 머리말의 자동 갱신 스위치. 체크 이력 갱신도 이 값을 따른다. */
  autoRefresh?: boolean;
}) {
  const { monitor, metrics, summary, history, incidents, failures, maintenance, loading, refreshing, errors, notFound, load } = useUptimeMonitorDetail(monitorId);
  const [openedAt] = useState(Date.now);
  // 확인·해제 결과는 다시 불러오기 전에 바로 보인다. 다시 불러온 값도 같다.
  const [acks, setAcks] = useState<Record<number, Acknowledgement | null>>({});
  const ackOf = (incident: TimelineIncident) => incident.id !== undefined && incident.id in acks ? acks[incident.id] ?? undefined : incident.ack;
  const [ackActionHost, setAckActionHost] = useState<HTMLSpanElement | null>(null);
  const ackCell = (incident: TimelineIncident) => {
    const ack = ackOf(incident);
    return ack ? <span className="block min-w-0">
      <span className="block wrap-anywhere text-text">{ack.by}</span>
      <span className="block type-caption-stack tabular-nums text-text-muted">{ackDetail(ack)}</span>
    </span> : <span className="text-text-faint">{incident.active ? ackNote() : '확인 없이 복구'}</span>;
  };
  // 이 모니터에 걸리는 켜진 인증서 규칙(전체 대상 포함). 남은 날이 그 기준 이하면 주의 색이다.
  const certRules = useAlertThresholds({ kind: 'direct', serviceId: monitorId }, 'cert_days_left', undefined, true);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  // 버킷 차트는 자기 데이터를 따로 불러오므로 새로고침 신호만 받는다.
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = () => { setRefreshKey((key) => key + 1); void load(); };
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [processing, setProcessing] = useState(false);
  // 수정 저장 중. 일시정지·삭제(processing)와 달리 버튼을 막지 않지만 새로고침 신호는 미룬다.
  const [saving, setSaving] = useState(false);
  // 체크 이력은 이 패널만 가진 데이터라 패널이 갱신한다.
  useAutoRefresh(refresh, 30_000, autoRefresh && !editing && !deleting && !processing);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => { void load(); }, [load]);
  // 화면의 새로고침이 패널의 새로고침을 겸한다. 마운트 때의 값은 건너뛴다(위의 첫 조회와 겹친다).
  // 변경 요청이 진행 중일 때의 신호는 버린다. 변경이 끝나면 다시 불러온다.
  const token = useHeldToken(refreshToken, processing || saving);
  const seenToken = useRef(token);
  useEffect(() => {
    if (seenToken.current === token) return;
    seenToken.current = token;
    void load();
  }, [token, load]);

  // 이미 지워졌으면 서버 데이터를 다시 불러와 화면에서 뺀다. 안내는 호출한 쪽(토스트)이 한다.
  const goneThenRethrow = (cause: unknown): never => {
    if (cause instanceof TargetGoneError) void onChanged?.();
    throw cause;
  };

  const updateMonitor = async (input: UptimeMonitorInput) => {
    if (!monitor) return;
    setSaving(true);
    try {
      // 패널의 모니터가 아니라 지금의 모니터 위에 입력한 값을 덮는다. 그 사이의 이동이나 일시정지를 되돌리지 않게.
      const latest = await readLatest(() => api.getUptimeMonitor(monitor.id), '수정').catch(goneThenRethrow);
      await api.updateUptimeMonitor(latest.id, { ...monitorInput(latest), ...input, expectedStatus: input.expectedStatus ?? latest.expectedStatus });
      toast.success('업타임 모니터를 수정했습니다');
      await load();
      await onChanged?.();
    } finally {
      if (alive.current) setSaving(false);
    }
  };

  const toggleActive = async () => {
    if (!monitor || processing || refreshing || errors.monitor) return;
    setProcessing(true);
    try {
      const latest = await readLatest(() => api.getUptimeMonitor(monitor.id), monitor.isActive ? '일시정지' : '재개').catch(goneThenRethrow);
      await api.updateUptimeMonitor(latest.id, monitorInput(latest, { isActive: !monitor.isActive }));
      await load();
      await onChanged?.();
    } catch (actionError) {
      toast.error(`${monitor.isActive ? '일시정지하지' : '재개하지'} 못했습니다. ${getErrorMessage(actionError)}`);
    } finally {
      if (alive.current) setProcessing(false);
    }
  };

  const deleteMonitor = async () => {
    if (!monitor || processing || refreshing || errors.monitor) return;
    setProcessing(true);
    try {
      await api.deleteUptimeMonitor(monitor.id);
      toast.success('업타임 모니터를 삭제했습니다');
      // 화면이 바뀔 때까지 조작을 막아 둔다(processing을 풀지 않는다).
      onDeleted();
    } catch (actionError) {
      toast.error(`모니터를 삭제하지 못했습니다. ${getErrorMessage(actionError)}`);
      // 성공하면 화면이 바뀔 때까지 풀지 않으므로 finally가 아니라 실패에서만 푼다.
      // react-doctor-disable-next-line no-loading-flag-reset-outside-finally
      if (alive.current) setProcessing(false);
    }
  };

  if (loading) {
    return <div role="status" className="flex h-64 items-center justify-center gap-3 text-text-muted"><LoaderCircle size={20} className="animate-spin" />업타임 모니터를 불러오는 중…</div>;
  }

  if (!monitor) {
    return (
      <EmptyState icon={CircleAlert} title={notFound ? '업타임 모니터를 찾을 수 없습니다' : '업타임 모니터를 불러오지 못했습니다'} description={errors.monitor ?? undefined} headingLevel="h1">
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="secondary" loading={refreshing} onClick={() => void load()}>다시 시도</Button>
          <ButtonLink variant="secondary" to={crumbs[crumbs.length - 1].to}>{`${crumbs[crumbs.length - 1].label} 서버로`}</ButtonLink>
        </div>
      </EmptyState>
    );
  }

  // 장애 이력을 한 번도 받지 못했으면 그 섹션이 제자리에서 알리고 다시 시도를 둔다. 배너에 또 쓰면 다시 시도가 둘이 된다.
  const historyShown = Boolean(incidents && failures);
  const failedSources = [errors.monitor && '모니터', errors.metrics && '최근 체크', errors.summary && '30일 요약', errors.history && '90일 이력', historyShown && (errors.incidents || errors.failures || errors.maintenance) && '장애 이력'].filter((source): source is string => Boolean(source));
  const actionsDisabled = processing || refreshing || Boolean(errors.monitor);
  const push = monitor.type === 'push';
  const pushSection = push && <PushSignalSection monitor={monitor} disabled={actionsDisabled} onChanged={load} />;
  // 하트비트는 첫 신호 전에 주소가 가장 먼저 필요하다. 신호가 오기 시작하면 업타임 아래로 내린다.
  const pushFirst = push && !monitor.lastPushAt;
  // 머리말의 확인은 지금 진행 중인 장애 하나에만 둔다. 지난 장애는 이력 표에서 본다.
  const openIncident = monitor.isActive && !errors.incidents ? incidents?.find((incident) => incident.active && incident.id !== undefined) : undefined;
  // 장애 요약: 머리말의 상태 줄이 장애 중 체크 결과를 쓰지 않는 조건(UptimeLatestCheck)과 같다. 원인은 마지막 실패한 체크의 문구다.
  const down = monitor.isActive && monitor.status === 'unhealthy' && !errors.monitor && !errors.incidents ? incidents?.find((incident) => incident.active) : undefined;
  const lastFailure = metrics?.reduce<UptimeMonitorMetric | undefined>((last, item) => item.status !== 'success' && (!last || item.checkedAt > last.checkedAt) ? item : last, undefined);

  const response = !push && <MonitorResponseTimeChart monitorId={monitor.id} incidents={incidents ?? []}
    failures={(failures ?? []).map(failureEvent)} range={range ?? (down ? incidentRange(down.startedAt, openedAt) : '6h')}
    onRangeChange={onRangeChange} refreshKey={refreshKey + token} />;

  return (
    <div className="page-stack">
      <TargetHeader
        title={monitor.name}
        crumbs={crumbs}
        back={back}
        // 상태 줄은 세 묶음이다: 사실(상태·점검·최근 체크), 진행 중 장애(확인), 조작(일시정지). 묶음 사이는 묶음 안보다 넓다.
        status={<>
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-2">
            {errors.monitor ? <StatusLight tone="idle" label="확인 불가" /> : <UptimeMonitorStatusBadge monitor={monitor} header />}
            {monitor.isActive && monitor.maintenance && <MaintenanceNote maintenance={monitor.maintenance} />}
            <UptimeLatestCheck monitor={monitor} metrics={metrics} incidents={incidents}
              incidentsError={errors.monitor ? '모니터 상태를 갱신한 뒤 다시 확인하세요.' : errors.incidents} />
          </span>
          {/* 반복 알림 상태는 모니터 정보에 있다. 상태 줄에는 지금 할 일(장애 확인)만 남긴다. */}
          {openIncident?.id !== undefined && <span className="inline-flex sm:ml-3">
            <AckControl incidentId={openIncident.id} ack={ackOf(openIncident)} actionHost={ackActionHost} actionSize="sm"
              onChange={(ack) => { setAcks((current) => ({ ...current, [openIncident.id!]: ack ?? null })); void load(); }} />
          </span>}
          {/* 상태와 그 상태를 바꾸는 액션을 붙여 둔다. */}
          <span className="inline-flex sm:ml-3">
            <ViewerLock><ActiveToggleButton active={monitor.isActive} disabled={actionsDisabled} loading={processing} onClick={() => void toggleActive()} /></ViewerLock>
          </span>
        </>}
        // 업타임 모니터는 EveryUp이 직접 확인한다: 연결 방식은 확인 대상과 간격이고, 그것을 바꾸는 곳은 수정이다.
        connection={{
          kind: 'uptime',
          detail: push
            ? <>{monitorAddress(monitor)}{monitor.gracePeriod ? `, 유예 ${formatSeconds(monitor.gracePeriod)}` : ''}</>
            : <><span className="font-mono">{monitorAddress(monitor)}</span>, 확인 주기 {formatSeconds(monitor.interval)}</>,
          action: { label: '수정', onClick: () => setEditing(true), disabled: actionsDisabled },
        }}
        fieldsLabel="모니터 정보"
        fields={[...metaFields(monitor), ...(openIncident?.repeat ? [{ label: '반복 알림', value: repeatStatus(openIncident.repeat) }] : [])]}
        // 확인할 장애가 있으면 장애 확인이 먼저다. 옮기기와 삭제는 더보기다(DESIGN.md §4.13).
        actions={<>
          {openIncident?.id !== undefined && !ackOf(openIncident) && <span ref={setAckActionHost} className="contents" />}
          <ButtonLink collapseLabel variant={openIncident?.id !== undefined && !ackOf(openIncident) ? 'secondary' : 'primary'} to={alertRulesPath({ kind: 'direct', serviceId: monitor.id })}>
            <Bell />알림 규칙
          </ButtonLink>
          <OverflowMenu items={[
            ...menuItems,
            { label: '삭제', icon: Trash2, danger: true, disabled: actionsDisabled, onSelect: () => setDeleting(true) },
          ]} />
        </>}
        refresh={pageRefresh}
      />
      {notice}

      {failedSources.length > 0 && (
        <LoadErrorBanner title={`${failedSources.join(', ')}${objectParticle(failedSources[failedSources.length - 1])} 불러오지 못했습니다`}
          message="이전에 불러온 데이터가 있으면 그대로 둡니다." onRetry={() => { if (!processing) void load(); }} retrying={refreshing} />
      )}

      {/* 장애 중이면 제목 없는 장애 요약(원인 한 번, 뒤 40px) → 이번 장애의 기록 → 응답 추이 → 업타임(기간별 수치 + 90일 띠 + 장애 이력) 순서. 모니터 이름이 h1이고 구역 제목은 그 아래 h2다.
          구역마다 제목이 보이므로 사이는 section(32px)이다. 업타임 제목을 숨겼을 때는 수치가 장애 기록의 마지막 줄처럼 읽혔다(DESIGN.md §3.7). */}
      <NowBlock now={[down && <IncidentFigures key="incident" durationSec={down.durationSec} startedAt={down.startedAt}
        cause={lastFailure ? checkFailureText(lastFailure) : down.message} />]}>
        <div className="space-y-section">
          {/* 진행 중 장애의 기록이 맨 앞이다(장애 우선 배치, DESIGN.md §4.7). 90일 이력 뒤에 두면 휴대폰에서 y≈960까지 내려갔다.
              확인·해제와 새로 고침마다 다시 불러온다. */}
          {openIncident?.id !== undefined && (
            <IncidentTimeline incidentId={openIncident.id} reloadKey={`${refreshKey}-${token}-${ackOf(openIncident)?.at ?? ''}`} causeShown={Boolean(down)} />
          )}
          {down && response}
          {pushFirst && pushSection}
          <UptimeOverview
            stats={uptimeKpis({
              uptime24h: monitor.uptime, uptime30d: summary ? (summary.totalChecks > 0 ? summary.uptime : undefined) : errors.summary ? 'failed' : undefined,
              uptime90d: history ? (history.days.length > 0 ? history.percentage : undefined) : errors.history ? 'failed' : monitor.uptime90d,
              certExpiresAt: monitor.certExpiresAt,
              certWarnDays: certWarnDaysOf(certRules),
            })}
            days={(history?.days ?? []).map((day) => {
              const runs = runsOnDate(maintenance ?? [], day.date);
              return { date: day.date, uptime: day.uptime, maintenance: runs.length > 0 || day.maintenance ? maintenanceDayLines(runs, day) : undefined };
            })}
            error={!history ? errors.history : undefined}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            headingLevel="h2"
            showTitle
          >
            <OutageHistory rows={incidents && failures ? historyRows(incidents, failures, maintenance ?? []) : null}
              selectedDate={selectedDate} onClearDate={() => setSelectedDate(null)} onRetry={() => void load()} retrying={refreshing} ackCell={ackCell} />
          </UptimeOverview>
          {push ? !pushFirst && pushSection : !down && response}
        </div>
      </NowBlock>

      {editing && <UptimeMonitorDialog monitor={monitor} onClose={() => setEditing(false)} onSave={updateMonitor} />}
      <ConfirmDialog
        isOpen={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => void deleteMonitor()}
        title={`${monitor.name} 모니터를 삭제할까요?`}
        message="수집된 상태와 체크 기록, 이 모니터만 대상으로 하는 알림 규칙도 함께 삭제됩니다. 되돌릴 수 없습니다."
        confirmLabel="모니터 삭제"
        isProcessing={processing}
      />
    </div>
  );
}
