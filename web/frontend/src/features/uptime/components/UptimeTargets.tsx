import { ackNote } from '../../incidents/ackText';
import { Link } from 'react-router-dom';
import { Button, StatusLight, Tooltip } from '../../../components/common';
import { useIsAdmin } from '../../../contexts/AuthContext';
import type { UptimeMonitor } from '../../../services/api';
import { formatDuration, formatFullDateTime } from '../../../utils/incidentFormat';
import { tableRowLinkHandlers } from '../../../utils/tableRowLink';
import { CELL_SECONDARY, HEAD_CELL, HEAD_CELL_END, STACKED_HEAD } from '../../../components/common/tableColumns';
import { checkHistoryNote, ongoingOutage, uptimeState } from '../uptimeState';
import { formatSeconds, formatUptimePair, latencyText, MONITOR_TYPE_LABEL, monitorAddress as address, uptimeText } from '../monitorKind';
import { RecentUptimeChecks } from './RecentUptimeChecks';
import { UptimeMonitorStatusBadge } from './UptimeMonitorStatusBadge';
import { UptimeTargetCard } from './UptimeTargetCard';
import { Pause, Play } from 'lucide-react';

interface Props {
  view: 'grid' | 'card';
  monitors: UptimeMonitor[];
  error: boolean;
  returnTo: string;
  /** 모니터 상세의 주소 */
  hrefFor: (monitor: UptimeMonitor) => string;
  loading: boolean;
  changingMonitor: string | null;
  onSetActive: (monitor: UptimeMonitor) => void;
  selected: ReadonlySet<string>;
  onSelect: (ids: string[], checked: boolean) => void;
}

const stateOrder = { down: 0, waiting: 1, maintenance: 2, up: 3, paused: 4 } as const;

function MonitorStatus({ monitor, error }: { monitor: UptimeMonitor; error: boolean }) {
  const incident = ongoingOutage(monitor, error);
  // 지속 시간은 상태와 같은 줄이다(`장애 · 6분`). 아래 줄에 두면 장애 카드만 주소 줄이 내려가 옆 카드와 줄이 어긋났다.
  return (
    <span>
    <span className="inline-flex flex-wrap items-center gap-x-1">
      {error ? <StatusLight tone="idle" label="확인 불가" /> : <UptimeMonitorStatusBadge monitor={monitor} />}
      {incident && <Tooltip content={`장애 시작 ${formatFullDateTime(incident.startedAt)}, ${formatDuration(incident.durationSec)} 지속${incident.message ? `. ${incident.message}` : ''}`} focusable>
        <span className="type-caption tabular-nums text-crit-text">· {formatDuration(incident.durationSec)}<span className="sr-only"> 지속</span></span>
      </Tooltip>}
    </span>
      {incident && <span className={`block ${CELL_SECONDARY} ${incident.ack ? 'text-text-muted' : 'text-text-faint'}`}>{ackNote(incident.ack)}</span>}
    </span>
  );
}

/** 대표 90일 업타임과 그 아래 보이는 24시간 보조 줄(DESIGN.md §2.7). 툴팁에 두면 키보드·터치로 열리지 않았다. */
function UptimePair({ monitor }: { monitor: UptimeMonitor }) {
  const { value, detail } = formatUptimePair(monitor.uptime90d, monitor.uptime);
  return <>{value}{detail && <span className={`block ${CELL_SECONDARY} text-text-muted`}>{detail}</span>}</>;
}

/** 평균 응답(최근 24시간, 성공한 체크만). 진행 중 장애가 있으면 흐리게 둔다: 지금의 응답은 최근 체크 줄(`시간 초과…`)이 말하고, 이 값은 장애 전 기준값이다. */
function Latency({ monitor, error }: { monitor: UptimeMonitor; error: boolean }) {
  return <span className={ongoingOutage(monitor, error) ? 'text-text-faint' : undefined}>{latencyText(monitor)}</span>;
}

function CheckHistory({ monitor, error }: { monitor: UptimeMonitor; error: boolean }) {
  const note = checkHistoryNote(monitor);
  if (note || !monitor.recentChecks) return <p className="type-caption text-text-muted">{note}</p>;
  return <RecentUptimeChecks metrics={monitor.recentChecks} paused={!monitor.isActive} stale={error} signal={monitor.type === 'push'} />;
}

// 방식 이름에 덧붙이는 설명은 마우스 힌트로만 둔다. 같은 값(기대 상태 코드)은 상세 머리말에 있어 행마다 Tab 지점을 늘리지 않는다.
function CheckMethod({ monitor }: { monitor: UptimeMonitor }) {
  const tip = {
    http: `HTTP, 기대 상태 코드 ${monitor.expectedStatus}${monitor.keyword ? `, 키워드 ${monitor.keywordMode === 'absent' ? '없어야 함' : '있어야 함'}` : ''}`,
    tcp: 'TCP 연결 확인', icmp: 'Ping 응답 확인', push: '정기 작업이 보내는 신호를 기다립니다',
  }[monitor.type];
  return <Tooltip content={tip}>
    <span className="type-caption text-text-muted">{MONITOR_TYPE_LABEL[monitor.type]}</span>
  </Tooltip>;
}

export function UptimeTargets(props: Props) {
  const { view, error, returnTo, hrefFor } = props;
  // 읽기 전용 계정에게는 행의 일시정지·재개와 카드 선택을 두지 않는다(DESIGN.md §4.11). 눌러도 서버가 막는 조작이 켜져 보였다.
  const isAdmin = useIsAdmin();
  const targets = [...props.monitors].sort((a, b) => stateOrder[uptimeState(a)] - stateOrder[uptimeState(b)]);
  // 선택은 카드와 표 두 보기가 같다(일괄 일시정지·재개·삭제). 표가 기본 보기인데 선택이 카드에만 있어 일괄 작업이 숨어 있었다.
  const checkbox = (monitor: UptimeMonitor) => (
    <input type="checkbox" aria-label={`${monitor.name} 선택`} checked={props.selected.has(monitor.id)}
      onChange={(event) => props.onSelect([monitor.id], event.target.checked)} className="h-4 w-4 cursor-pointer accent-accent" />
  );
  // 상태와 무관하게 같은 모양(quiet)이고, 아이콘만 보이는 폭에서는 툴팁이 이름을 보인다.
  const action = (monitor: UptimeMonitor, className = '') => {
    const verb = monitor.isActive ? '일시정지' : '재개';
    return (
      <Tooltip content={verb}>
        <Button size="sm" variant="quiet" className={`min-h-11 min-w-11 px-2 ${className}`}
          loading={props.changingMonitor === monitor.id}
          disabled={props.loading || error || props.changingMonitor !== null}
          aria-label={`${monitor.name} ${verb}`}
          onClick={() => props.onSetActive(monitor)}>
          {/* 재생 삼각형은 무게중심이 왼쪽에 있어 아이콘만 있을 때 1px 오른쪽으로 옮긴다. */}
          {monitor.isActive ? <Pause /> : <Play className="translate-x-px @5xl:translate-x-0" />}
          <span className="hidden @5xl:inline">{verb}</span>
        </Button>
      </Tooltip>
    );
  };

  if (view === 'card') {
    return <div className="@container"><div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3">
      {targets.map((monitor) => <UptimeTargetCard key={monitor.id} to={hrefFor(monitor)} returnTo={returnTo}
        title={monitor.name} status={<MonitorStatus monitor={monitor} error={error} />} endpoint={address(monitor)}
        meta={<div className="relative w-full space-y-heading">
          {/* 라벨은 12px 흐린 글자, 값은 13px 라벨 역할이라 둘이 한 덩어리로 읽히지 않는다. */}
          <dl className="grid grid-cols-2 gap-3 type-caption text-text-muted">
            <div className="space-y-intra"><dt>업타임 · 90일</dt><dd className="type-stat tabular-nums text-text"><UptimePair monitor={monitor} /></dd></div>
            <div className="space-y-intra"><dt>평균 응답 · 24시간</dt><dd className="type-stat tabular-nums text-text"><Latency monitor={monitor} error={error} /></dd></div>
            <div className="space-y-intra"><dt>방식</dt><dd className="type-label text-text">{MONITOR_TYPE_LABEL[monitor.type]}</dd></div>
            <div className="space-y-intra"><dt>확인 주기</dt><dd className="type-label tabular-nums text-text">{formatSeconds(monitor.interval)}</dd></div>
          </dl>
          <div className="space-y-label">
            <p className="type-caption text-text-muted">최근 체크{monitor.recentChecks?.length ? ` · ${Math.min(monitor.recentChecks.length, 10)}회` : ''}</p>
            <CheckHistory monitor={monitor} error={error} />
          </div>
        </div>}
        actions={isAdmin && <div className="flex items-center gap-3">
          {/* 이름표 없는 체크 상자는 무엇을 하는지 읽히지 않았다. 보이는 `선택`을 붙인다(낭독 이름은 `{이름} 선택`). */}
          <label className="-m-3 inline-flex cursor-pointer items-center gap-1.5 p-3 type-caption text-text-muted sm:-m-2 sm:p-2">
            {checkbox(monitor)}선택
          </label>
          {action(monitor)}
        </div>} />)}
    </div></div>;
  }

  // 열은 중요한 순서로 한 단계씩 접힌다(업타임 @xl → 최근 체크 @2xl → 평균 응답 @3xl → 방식·확인 주기 @4xl). 접힌 값은 이름 아래 줄로 간다.
  // 이전에는 다섯 열이 @3xl 한 지점에서 함께 사라졌다. @lg 미만(1열)에서는 상태 열도 이름 줄 오른쪽으로 접고, 행은 세 줄이다:
  // 이름·상태 / 체크 주소 / 업타임·응답. 방식·확인 주기와 최근 체크는 상세가 말한다(2026-12-18: 다섯 줄이 쌓여 390px에 대상 하나만 읽혔다).
  return <div className="@container table-bleed">
    <table aria-label="업타임 모니터" className="w-full table-fixed text-left type-control">
      <caption className="sr-only">장애 우선 목록입니다. 최근 체크 결과와 장애 지속 시간을 목록에서 확인하고, 이름을 눌러 상세로 이동합니다.</caption>
      <thead className={`border-b border-border ${STACKED_HEAD}`}><tr>
        {isAdmin && <th scope="col" className="w-10 pt-2.5 pb-2 pl-4"><span className="sr-only">선택</span></th>}
        <th scope="col" className={`hidden w-28 @lg:table-cell ${HEAD_CELL}`}><span>상태</span></th>
        <th scope="col" className={HEAD_CELL}><span>대상 · 체크 주소</span></th>
        <th scope="col" className={`hidden w-20 @4xl:table-cell ${HEAD_CELL}`}><span>방식</span></th>
        <th scope="col" className={`hidden w-20 @4xl:table-cell ${HEAD_CELL_END}`}><span>확인 주기</span></th>
        <th scope="col" className={`hidden w-24 @xl:table-cell @5xl:w-32 ${HEAD_CELL_END}`}><span>업타임 · 90일</span></th>
        {/* 열 이름이 기간을 말한다(§2.7 `이름 · 기간`): 막대는 최근 10회(약 5분)이고, 같은 모양이 서버 목록에서는 24시간이었다. */}
        <th scope="col" className={`hidden w-32 @3xl:table-cell ${HEAD_CELL_END}`}><span>평균 응답 · 24시간</span></th>
        <th scope="col" className={`hidden w-48 @2xl:table-cell @5xl:w-56 ${HEAD_CELL}`}><span>최근 체크 · 10회</span></th>
        {isAdmin && <th scope="col" className="w-14 px-1 pt-2.5 pb-2 @5xl:w-28"><span className="sr-only">모니터 상태 변경</span></th>}
      </tr></thead>
      <tbody>{targets.map((monitor) => (
        <tr key={monitor.id} {...tableRowLinkHandlers} className="table-row-link align-top transition-colors hover:bg-surface-hover has-[input:checked]:bg-surface-hover">
          {/* 체크 상자는 첫 줄 글자(20px 줄)의 가운데에 선다. 칸 전체가 누르는 자리다. */}
          {isAdmin && <td className="p-0"><label className="flex cursor-pointer py-3.5 pl-4">{checkbox(monitor)}</label></td>}
          <td className="hidden px-4 py-3 @lg:table-cell"><MonitorStatus monitor={monitor} error={error} /></td>
          <td className="min-w-0 px-4 py-3">
            {/* 이름은 이 행의 주인공이라 자르지 않고 줄을 바꾼다(DESIGN.md §4.5). 주소는 보조 값이라 한 줄로 자르고, 잘렸을 때만 힌트를 둔다. */}
            <div className="flex items-start gap-3">
              <Link data-row-link to={hrefFor(monitor)} state={{ returnTo }} className="block min-w-0 flex-1 font-medium text-text wrap-anywhere">{monitor.name}</Link>
              <div className="shrink-0 text-right @lg:hidden"><MonitorStatus monitor={monitor} error={error} /></div>
            </div>
            <Tooltip content={address(monitor)} overflow><p className={`mt-1 truncate text-xs text-text-muted ${monitor.type === 'push' ? '' : 'font-mono'}`}>{address(monitor)}</p></Tooltip>
            <div className="mt-2 space-y-label @4xl:hidden">
              <p className="flex flex-wrap gap-x-3 gap-y-1 type-caption text-text-muted">
                <span className="whitespace-nowrap @max-lg:hidden">{MONITOR_TYPE_LABEL[monitor.type]}, 확인 주기 {formatSeconds(monitor.interval)}</span>
                <span className="whitespace-nowrap @xl:hidden">업타임 {uptimeText(monitor)}</span>
                {monitor.type !== 'push' && <span className="whitespace-nowrap @3xl:hidden">응답 {latencyText(monitor)}</span>}
              </p>
              <div className="hidden @lg:block @2xl:hidden"><CheckHistory monitor={monitor} error={error} /></div>
            </div>
          </td>
          <td className="hidden px-4 py-3 @4xl:table-cell"><CheckMethod monitor={monitor} /></td>
          <td className="hidden px-4 py-3 text-right tabular-nums text-text-muted @4xl:table-cell">{formatSeconds(monitor.interval)}</td>
          {/* 대표는 90일, 24시간은 값 아래 보조 줄이다(DESIGN.md §2.7). 최근 체크 칸이 이미 두 줄이라 행이 늘지 않는다. */}
          <td className="hidden px-4 py-3 text-right tabular-nums text-text @xl:table-cell"><UptimePair monitor={monitor} /></td>
          <td className="hidden whitespace-nowrap px-4 py-3 text-right tabular-nums text-text @3xl:table-cell"><Latency monitor={monitor} error={error} /></td>
          <td className="hidden px-4 py-3 @2xl:table-cell"><CheckHistory monitor={monitor} error={error} /></td>
          {isAdmin && <td className="px-1 py-3 text-right">{action(monitor, '-my-3')}</td>}
        </tr>
      ))}</tbody>
    </table>
  </div>;
}
