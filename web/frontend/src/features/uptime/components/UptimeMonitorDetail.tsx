import { ackDetail, ackNote } from '../../incidents/ackText';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { toast } from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { Button, ButtonLink, ConfirmDialog, EmptyState, FOLD_ABOVE, HEAD_CELL, HIDE_BELOW, LoadErrorBanner, NowBlock, OverflowMenu, STATUS_GROUP, SegmentedControl, StatCard, StatusLight, Tooltip, Truncate, type GlobalTimeRange, type OverflowMenuItem, type StatusMark, type StatusTone } from '../../../components/common';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { useKeptState } from '../../../hooks/useKeptState';
import { useHeldToken } from '../../../hooks/useHeldToken';
import { api, type Acknowledgement, type AlertRule, type MonitorMaintenance, type TimelineIncident, type UptimeMonitor, type UptimeMonitorInput, type UptimeMonitorMetric } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { goToSection } from '../../../utils/goToSection';
import { tableRowLinkHandlers } from '../../../utils/tableRowLink';
import { readLatest, TargetGoneError } from '../../../utils/readLatest';
import { formatDate, formatDuration, formatFullDateTime, formatTableTime, hasDatedTimes } from '../../../utils/incidentFormat';
import { alertRulesPath, thresholdRules } from '../../alerts/alertTarget';
import type { ServerRow } from '../../servers/serverStatus';
import { HeaderTextAction, TargetHeader } from '../../targets/TargetHeader';
import { monitorInput } from '../monitorInput';
import { useUptimeMonitorDetail } from '../useUptimeMonitorDetail';
import { MonitorResponseTimeChart } from './MonitorResponseTimeChart';
import { incidentRange } from '../../incidents/incidentRange';
import type { ResponseFailure } from './ResponseTimeCard';
import { OutageAlertOff } from './OutageAlertOff';
import { DetailSkeleton } from '../../../components/skeleton';
import { UptimeLatestCheck } from './UptimeLatestCheck';
import { UptimeMonitorDialog } from './UptimeMonitorDialog';
import { UptimeMonitorStatusBadge } from './UptimeMonitorStatusBadge';
import { UptimeOverview } from './UptimeOverview';
import { certStat, certWarnDaysOf, uptimeStat } from '../uptimeKpis';
import { checkFailureText, withRawError } from '../uptimeState';
import { MONITOR_TYPE_LABEL, monitorAddress } from '../monitorKind';
import { PushSignalSection } from './PushSignalSection';
import { maintenanceDayLines, runsOnDate } from '../../maintenance/maintenanceText';
import { MaintenanceNote } from '../../maintenance/MaintenanceNote';
import { Bell, CircleAlert, Pause, Play, Trash2, X } from 'lucide-react';
import { ViewerLock } from '../../../components/common/ViewerLock';
import { IncidentCard, MonitorIncidentCard } from '../../incidents/IncidentCard';
import { objectParticle } from '../../incidents/ackText';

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
      note: run.failures > 0 ? `점검 중 실패 ${run.failures}회, 업타임 계산에서 제외` : undefined,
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
// 장애 행은 그 장애의 화면으로 간다. 확인 처리한 진행 중 장애의 화면은 이 모니터라(IncidentAckPage) 갈 곳이 없다(일시정지한 모니터의 행).
const incidentPath = ({ incident }: HistoryRow) => incident?.id !== undefined && !(incident.active && incident.ack) ? `/incidents/${incident.id}` : undefined;
const onDate = (row: HistoryRow, date: string) => new Date(row.at).toLocaleDateString('sv-SE') === date;
const durationText = (row: HistoryRow) => row.durationSec !== undefined ? formatDuration(row.durationSec) : row.kind === 'maintenance' && row.active ? '진행 중' : '-';

// 페이지의 맨 아래 구역. 90일 띠에서 날짜를 고르면 그날 이력만 남는다. 장애 카드가 말하는 진행 중 장애(current)는 rows에 없다.
// rows가 null이면 조회에 실패한 것이다. 섹션을 지우면 "장애가 없는 모니터"와 구분되지 않으므로 제목은 남긴다.
function OutageHistory({ rows, current, selectedDate, filter, onFilterChange: setFilter, headingRef, onClearDate, onRetry, retrying, ackCell }: {
  rows: HistoryRow[] | null; current?: TimelineIncident; selectedDate: string | null; onClearDate: () => void;
  filter: HistoryFilter; onFilterChange: (filter: HistoryFilter) => void; headingRef: RefObject<HTMLHeadingElement | null>; onRetry: () => void; retrying: boolean;
  ackCell: (incident: TimelineIncident) => ReactNode;
}) {
  const headingId = useId();
  const [expanded, setExpanded] = useKeptState('history', false);
  const visible = (rows ?? []).filter((row) => (filter === 'all' || row.kind === filter)
    && (!selectedDate || onDate(row, selectedDate)));
  const shown = expanded ? visible : visible.slice(0, HISTORY_ROWS);
  const hasMaintenance = (rows ?? []).some((row) => row.kind === 'maintenance');
  // 오늘이 아닌 행이 있으면 모든 행에 날짜를 붙인다(`오늘 20:16`, `11월 12일 14:02`). 시각과 날짜만 있는 칸이 섞였다.
  const dated = hasDatedTimes(shown.map((row) => row.at));
  return (
    // 이력 → 더 보기 8px. 표는 카드 없이 바탕 위에 선다(DESIGN.md §4.14).
    <section aria-labelledby={headingId} className="space-y-label">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {/* 점검은 장애가 아니라 제목이 `이력`이다. */}
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className="scroll-mt-5 type-section-title text-text">{hasMaintenance ? '이력' : '장애 이력'}</h2>
        {selectedDate && (
          // 누르면 이 버튼이 사라진다. 포커스는 날짜를 골랐던 90일 띠로 돌아간다.
          <Button size="sm" variant="ghost" aria-label={`${formatDate(selectedDate)} 선택 해제`}
            onClick={onClearDate}>
            {formatDate(selectedDate)}<X />
          </Button>
        )}
        {rows && rows.length > 0 && <div className="ml-auto"><SegmentedControl options={hasMaintenance ? [...HISTORY_FILTERS, MAINTENANCE_FILTER] : HISTORY_FILTERS} value={filter} onChange={setFilter} ariaLabel="장애 이력 구분" /></div>}
      </div>
      {!rows ? (
        <LoadErrorBanner inline title="장애 이력을 불러오지 못했습니다" onRetry={onRetry} retrying={retrying} />
      ) : rows.length === 0 ? (
        <p className="border-t border-border py-3 type-body text-text-muted">{current ? '이번 장애 외에는 90일 동안 기록이 없습니다' : '최근 90일 동안 기록된 장애가 없습니다'}</p>
      ) : visible.length === 0 ? (
        <p className="border-t border-border py-3 type-body text-text-muted">{current && filter === 'all' && selectedDate && selectedDate >= new Date(current.startedAt).toLocaleDateString('sv-SE')
          ? '이번 장애 외에는 이날 기록이 없습니다' : '조건에 맞는 이력이 없습니다'}</p>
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
                const to = incidentPath(row);
                return (
                  <tr key={row.key} {...(to ? tableRowLinkHandlers : {})}
                    className={`border-t border-border align-top transition-colors ${to ? 'table-row-link hover:bg-surface-hover' : ''}`}>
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
                        {to ? <Link to={to} data-row-link className="text-text">{row.message || '원인 기록 없음'}</Link> : row.detail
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
        <Button size="sm" variant="ghost" className="px-4" onClick={() => setExpanded((value) => !value)}>
          {expanded ? '접기' : `${visible.length - HISTORY_ROWS}개 더 보기`}
        </Button>
      )}
    </section>
  );
}

/** 상태 줄의 확인 방식 한 마디: `HTTP · 체크 주기 30초 · 성공 상태 코드 200`. 주소는 앞 묶음이 말한다. */
function checkMethod(monitor: UptimeMonitor): string {
  const every = formatDuration(monitor.interval, { exact: true });
  return (monitor.type === 'push'
    ? [MONITOR_TYPE_LABEL.push, `작업 주기 ${every}`, monitor.gracePeriod && `유예 ${formatDuration(monitor.gracePeriod, { exact: true })}`]
    : [MONITOR_TYPE_LABEL[monitor.type], `체크 주기 ${every}`, monitor.type === 'http' && `성공 상태 코드 ${monitor.expectedStatus}`,
      monitor.type === 'http' && monitor.keyword && `키워드 ${monitor.keywordMode === 'absent' ? '미포함' : '포함'}`]
  ).filter(Boolean).join(' · ');
}

// 일시정지/재개. 제목 줄의 오른쪽 조작이라 상태 줄의 길이가 바뀌어도 제자리이고, 두 글자의 폭이 같아 다시 누르면 되돌아간다(DESIGN.md §4.1).
function ActiveToggleButton({ active, disabled, loading, onClick }: { active: boolean; disabled: boolean; loading: boolean; onClick: () => void }) {
  return (
    <Button collapseLabel variant="secondary" data-active-toggle="" className="sm:min-w-24" disabled={disabled} loading={loading} onClick={onClick}>
      {active ? <Pause /> : <Play />}
      {active ? '일시정지' : '재개'}
    </Button>
  );
}

/** 업타임 모니터 하나의 페이지 본문(DESIGN.md §4.7 대상 상세). 머리말은 다른 대상과 같은 TargetHeader다. */
export function UptimeMonitorDetail({ monitorId, crumbs, back, refresh: pageRefresh, range, notice, onDeleted, menuItems = [], onChanged, refreshToken = 0, autoRefresh = true, compare, server }: {
  monitorId: string;
  /** 이 모니터의 서버. 차트에서 고정한 시각이 갈 곳을 정한다. */
  server: ServerRow;
  /** 위 단계(서버). 모니터 이름이 이 뒤에 붙는다. */
  crumbs: { label: string; to: string }[];
  /** 좁은 화면의 복귀 링크. 목록에서 열었으면 그 목록이다. */
  back?: { label: string; to: string };
  /** 머리말의 갱신 상태(서버 데이터와 이 모니터의 데이터를 함께 다시 불러온다) */
  refresh: Parameters<typeof TargetHeader>[0]['refresh'];
  range?: GlobalTimeRange;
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
  /** 진행 중 장애 카드의 아래 줄: 이 서버의 다른 데이터를 장애 전후로 견준다. 서버의 데이터는 페이지가 안다. */
  compare?: (incident: { id: number; startedAt: string }, reloadKey: number) => ReactNode;
}) {
  const { monitor, metrics, summary, history, incidents, failures, maintenance, loading, refreshing, errors, notFound, load } = useUptimeMonitorDetail(monitorId);
  // 켜진 규칙이 없으면 상태 줄에 `장애 알림 꺼짐`이 한 줄 더 생기므로 화면을 그리기 전에 안다. 못 읽었으면 null이다.
  const [alertRules, setAlertRules] = useState<AlertRule[] | null>();
  useEffect(() => {
    let active = true;
    api.getAlertRules().then((rows) => { if (active) setAlertRules(rows ?? []); }, () => { if (active) setAlertRules(null); });
    return () => { active = false; };
  }, []);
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
    </span> : <span className="text-text-faint">{incident.active ? ackNote() : '확인 처리 없이 복구'}</span>;
  };
  // 이 모니터에 걸리는 켜진 인증서 규칙(전체 대상 포함). 남은 날이 그 기준 이하면 주의 색이다.
  const certRules = thresholdRules(alertRules ?? [], { kind: 'direct', serviceId: monitorId }, new Set(['cert_days_left']), undefined, true);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const historyHeading = useRef<HTMLHeadingElement>(null);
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
      toast.success(`${monitor.name} 모니터를 ${monitor.isActive ? '일시정지' : '재개'}했습니다`);
      await load();
      await onChanged?.();
    } catch (actionError) {
      toast.error(`모니터를 ${monitor.isActive ? '일시정지하지' : '재개하지'} 못했습니다. ${getErrorMessage(actionError)}`);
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

  if (loading || (monitor && alertRules === undefined)) {
    return <DetailSkeleton label="업타임 모니터를 불러오는 중…" tabs={false} />;
  }

  if (!monitor) {
    return (
      <EmptyState icon={CircleAlert} title={notFound ? '업타임 모니터를 찾을 수 없습니다' : '업타임 모니터를 불러오지 못했습니다'} description={errors.monitor ?? undefined} headingLevel="h1">
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="secondary" loading={refreshing} onClick={() => void load()}>다시 시도</Button>
          <ButtonLink variant="secondary" to={crumbs[crumbs.length - 1].to}>{`${crumbs[crumbs.length - 1].label} 서버 보기`}</ButtonLink>
        </div>
      </EmptyState>
    );
  }

  // 장애 이력을 한 번도 받지 못했으면 그 섹션이 제자리에서 알리고 다시 시도를 둔다. 배너에 또 쓰면 다시 시도가 둘이 된다.
  const historyShown = Boolean(incidents && failures);
  const failedSources = [errors.monitor && '모니터', errors.metrics && '최근 체크', errors.summary && '30일 업타임', errors.history && '90일 이력', historyShown && (errors.incidents || errors.failures || errors.maintenance) && '장애 이력'].filter((source): source is string => Boolean(source));
  const actionsDisabled = processing || refreshing || Boolean(errors.monitor);
  const push = monitor.type === 'push';
  const pushSection = push && <PushSignalSection monitor={monitor} disabled={actionsDisabled} onChanged={load} />;
  // 하트비트는 첫 신호 전에 주소가 가장 먼저 필요하다. 신호가 오기 시작하면 업타임 아래로 내린다.
  const pushFirst = push && !monitor.lastPushAt;
  // 지금 이어지는 장애. 위의 장애 카드가 이 장애를 말하므로 이력 표에서는 뺀다. 일시정지면 카드가 없고 표에 남는다.
  const outage = monitor.isActive && !errors.incidents ? incidents?.find((incident) => incident.active) : undefined;
  // 원인은 마지막으로 실패한 체크의 문구다.
  const lastFailure = metrics?.reduce<UptimeMonitorMetric | undefined>((last, item) => item.status !== 'success' && (!last || item.checkedAt > last.checkedAt) ? item : last, undefined);
  const cause = lastFailure ? checkFailureText(lastFailure) : outage?.message;
  const outageRows = incidents && failures ? historyRows(incidents.filter((incident) => incident !== outage), failures, maintenance ?? []) : null;
  const dayCount = selectedDate ? outageRows?.filter((row) => onDate(row, selectedDate)).length : 0;
  const cert = monitor.certExpiresAt ? certStat(monitor.certExpiresAt, certWarnDaysOf(certRules)) : undefined;

  return (
    <div className="page-stack">
      <TargetHeader
        title={monitor.name}
        crumbs={crumbs}
        back={back}
        // 제목 아래 한 줄: 상태 | 주소 | 방식과 수정 | 최근 체크, 그리고 알림 켜기. 진행 중 장애의 내용은 아래 장애 카드에만 있다.
        status={<>
          <span className={`${STATUS_GROUP} inline-flex flex-wrap items-center gap-x-3 gap-y-1`}>
            {errors.monitor ? <StatusLight tone="idle" label="확인 불가" /> : <UptimeMonitorStatusBadge monitor={monitor} header />}
            {monitor.isActive && monitor.maintenance && <MaintenanceNote maintenance={monitor.maintenance} />}
          </span>
          {!push && <span className={STATUS_GROUP}><Truncate text={monitorAddress(monitor)} className="block max-w-md font-mono" /></span>}
          <span className={`${STATUS_GROUP} inline-flex flex-wrap items-center gap-x-3`}>
            {checkMethod(monitor)}
            <ViewerLock><HeaderTextAction label="수정" onClick={() => setEditing(true)} disabled={actionsDisabled} /></ViewerLock>
          </span>
          <span className={`${STATUS_GROUP} inline-flex flex-wrap items-center gap-x-3 empty:hidden`}>
            <UptimeLatestCheck monitor={monitor} metrics={metrics} resultHidden={outage !== undefined && monitor.status === 'unhealthy'} />
          </span>
          {monitor.isActive && <span className="inline-flex empty:hidden"><OutageAlertOff key={monitor.id} monitor={monitor} initialRules={alertRules ?? null} /></span>}
        </>}
        // 확인할 장애가 있으면 확인 처리가 먼저다. 옮기기와 삭제는 더보기다(DESIGN.md §4.13).
        actions={<>
          {outage?.id !== undefined && !ackOf(outage) && <span ref={setAckActionHost} className="contents" />}
          <ViewerLock><ActiveToggleButton active={monitor.isActive} disabled={actionsDisabled} loading={processing} onClick={() => void toggleActive()} /></ViewerLock>
          <ButtonLink collapseLabel variant="secondary" to={alertRulesPath({ kind: 'monitor', serviceId: monitor.id })}>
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
          message="이전에 불러온 정보가 있으면 그대로 표시합니다." onRetry={() => { if (!processing) void load(); }} retrying={refreshing} />
      )}

      {/* 순서: (진행 중) 장애 카드 → 업타임과 인증서 → 체크 응답 시간 → 장애 이력. 카드 셋은 `지금 상태` 묶음이고 둘째 칸(원인, 90일 띠, 차트)이 한 세로선에서 시작한다. */}
      <div className="space-y-section">
        {pushFirst && pushSection}
        <NowBlock now={[
          outage && (outage.id !== undefined
            ? <MonitorIncidentCard key={`incident-${outage.id}`} incident={{ ...outage, id: outage.id }} cause={cause} ack={ackOf(outage)} ackActionHost={ackActionHost}
                onAckChange={(ack) => { setAcks((current) => ({ ...current, [outage.id!]: ack ?? null })); void load(); }}
                reloadKey={`${refreshKey}-${token}-${ackOf(outage)?.at ?? ''}`} compare={compare?.({ id: outage.id, startedAt: outage.startedAt }, refreshKey + token)} />
            : <IncidentCard key="incident" durationSec={outage.durationSec} startedAt={outage.startedAt} cause={cause} />),
          <div key="uptime" className="@container">
            <div className={`grid gap-tile ${cert ? '@3xl:grid-cols-[minmax(0,1fr)_14.5rem]' : ''}`}>
              <UptimeOverview
                label="업타임"
                stat={uptimeStat({
                  uptime24h: monitor.uptime, uptime30d: summary ? (summary.totalChecks > 0 ? summary.uptime : undefined) : errors.summary ? 'failed' : undefined,
                  uptime90d: history ? (history.days.length > 0 ? history.percentage : undefined) : errors.history ? 'failed' : monitor.uptime90d,
                })}
                days={(history?.days ?? []).map((day) => {
                  const runs = runsOnDate(maintenance ?? [], day.date);
                  return { date: day.date, uptime: day.uptime, maintenance: runs.length > 0 || day.maintenance ? maintenanceDayLines(runs, day) : undefined };
                })}
                error={!history ? errors.history : undefined}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                dayHistory={dayCount ? { count: dayCount, onShow: () => { setHistoryFilter('all'); goToSection(historyHeading.current); } } : undefined}
                stripRef={strip}
              />
              {cert && <StatCard label="인증서 만료" status={cert.status} unit={cert.unit}
                value={cert.status ? <span className={cert.status.tone === 'error' ? 'text-crit-text' : 'text-attn-text'}>{cert.value}</span> : cert.value} />}
            </div>
          </div>,
          !push && <MonitorResponseTimeChart key="response" monitorId={monitor.id} server={server} incidents={incidents ?? []}
            failures={(failures ?? []).map(failureEvent)} range={range ?? (outage ? incidentRange(outage.startedAt, openedAt, null) : '6h')}
            refreshKey={refreshKey + token} />,
        ]}>
          <div className="space-y-section">
            {!pushFirst && pushSection}
            <OutageHistory rows={outageRows} filter={historyFilter} onFilterChange={setHistoryFilter} headingRef={historyHeading} current={outage}
              selectedDate={selectedDate} onClearDate={() => { setSelectedDate(null); strip.current?.focus(); }} onRetry={() => void load()} retrying={refreshing} ackCell={ackCell} />
          </div>
        </NowBlock>
      </div>

      {editing && <UptimeMonitorDialog monitor={monitor} onClose={() => setEditing(false)} onSave={updateMonitor} />}
      <ConfirmDialog
        isOpen={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => void deleteMonitor()}
        title={`${monitor.name} 모니터를 삭제할까요?`}
        message="체크 기록과 장애 이력, 이 모니터만 대상으로 하는 알림 규칙도 함께 삭제됩니다. 되돌릴 수 없습니다."
        confirmLabel="모니터 삭제"
        isProcessing={processing}
      />
    </div>
  );
}
