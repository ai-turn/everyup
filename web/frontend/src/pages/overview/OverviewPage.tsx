import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ButtonLink, EmptyState, List, ListMore, ListRow, LoadErrorBanner, PageHeader, RefreshStatus, Section, Stat } from '../../components/common';
import { Skeleton } from '../../components/skeleton';
import { StatusShape } from '../../components/common/StatusShape';
import type { StatusTone } from '../../components/common/statusTone';
import { api, type LogServiceSummary, type ServiceHistoryPoint, type TimelineIncident, type UptimeMonitor } from '../../services/api';
import { formatDuration, formatIncidentTime } from '../../utils/incidentFormat';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useSpinAction } from '../../hooks/useSpinAction';
import { ALL_LOGS_PATH, NEW_SERVER_PATH, SERVERS_PATH, monitorPath, serverPath } from '../../features/servers/serverPaths';
import { STATE_LABEL, type ServerRow } from '../../features/servers/serverStatus';
import { useServers } from '../../features/servers/useServers';
import { SameHostSuggestions } from '../../features/servers/components/SameHostSuggestions';
import { UptimeStrip } from '../../features/uptime/components/UptimeStrip';
import { worstBuckets } from '../../features/uptime/uptimeBuckets';
import { useMonitorBuckets } from '../../features/uptime/useMonitorBuckets';
import { UPTIME_STATE_LIGHT, uptimeState } from '../../features/uptime/uptimeState';
import { ChevronRight, CircleCheck, Radar, RefreshCwOff } from 'lucide-react';

type Buckets = Record<string, ServiceHistoryPoint[]>;

/** 업타임 모니터 목록에 먼저 보이는 수. 나머지는 그 자리에서 펼친다. */
const MONITOR_PREVIEW = 6;

const SOURCE_LABELS: Record<string, string> = { timeline: '장애 이력', logs: '오류 로그' };
const STATE_ORDER: Record<StatusTone, number> = { error: 0, warn: 1, idle: 2, healthy: 3 };
const STATE_TEXT: Record<StatusTone, string> = { error: 'text-crit-text', warn: 'text-attn-text', idle: 'text-text-faint', healthy: 'text-ok-text' };

const episodeTitle = (episode: TimelineIncident) => episode.message || (episode.source === 'uptime' ? '업타임 체크 실패' : '컨테이너 상태 이상');
const serverPrefix = (id: string) => `${serverPath(id)}/`;
/** 모두 있을 때 가장 이른 시각. 하나라도 없으면 null(아직 다 불러온 적이 없다). */
const earliest = (...times: (Date | null)[]) => (times.every(Boolean) ? (times as Date[]).reduce((a, b) => (a < b ? a : b)) : null);

export function OverviewPage() {
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<TimelineIncident[]>([]);
  const [logSummary, setLogSummary] = useState<LogServiceSummary[] | null>(null);
  const [showAllMonitors, setShowAllMonitors] = useState(false);
  // loadedAt: 이력·로그 조회가 한 번 끝났다(성공이든 실패든, 스켈레톤을 거둔다). okAt: 둘 다 마지막으로 성공한 시각.
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [okAt, setOkAt] = useState<Date | null>(null);
  const [retrying, setRetrying] = useState(false);
  const pendingLoad = useRef<Promise<void> | null>(null);
  // 서버와 직접 대상의 상태는 서버 목록과 같은 훅과 판정을 쓴다. 따로 계산하면 개요와 서버 목록이 어긋난다.
  // 오류 로그는 요약 띠의 시간별 막대까지 필요해 아래 load가 직접 불러온다(서버별 합계만 주는 훅의 로그 요약은 끈다).
  const servers = useServers({ logSummary: false, includeDocker: true });
  const { poll, refresh: refreshServers } = servers;

  const monitors = useMemo(() => servers.rows.flatMap((row) => row.targets.monitors.map((monitor) => ({ monitor, row }))), [servers.rows]);
  const { buckets, failed: bucketFailures, updatedAt: bucketsAt, reload: reloadBuckets } = useMonitorBuckets(monitors.map(({ monitor }) => monitor.id));

  const load = useCallback(() => {
    // 두 재시도 버튼과 수동·자동 갱신이 겹쳐도 같은 조회가 끝나기를 기다린다.
    if (pendingLoad.current) return pendingLoad.current;
    pendingLoad.current = (async () => {
      const [timelineResult, logResult] = await Promise.allSettled([api.getIncidentTimeline(7, 6), api.getLogSummary()]);
      const failed: string[] = [];
      if (timelineResult.status === 'fulfilled') setTimeline(timelineResult.value ?? []); else failed.push('timeline');
      if (logResult.status === 'fulfilled') setLogSummary(logResult.value ?? []); else failed.push('logs');
      setFailedSources(failed);
      setLoadedAt(new Date());
      if (failed.length === 0) setOkAt(new Date());
    })().finally(() => { pendingLoad.current = null; });
    return pendingLoad.current;
  }, []);
  const loadAll = useCallback(() => Promise.all([load(), refreshServers(), reloadBuckets()]).then(() => undefined), [load, refreshServers, reloadBuckets]);

  const retry = async () => {
    setRetrying(true);
    try {
      await loadAll();
    } finally {
      setRetrying(false);
    }
  };

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [load]);
  const [autoRefresh, setAutoRefresh] = useState(true);
  useAutoRefresh(() => { void load(); poll(); void reloadBuckets(); }, 30_000, autoRefresh);
  // 직접 누른 새로고침만 아이콘을 돌린다 — 30초 자동 갱신마다 버튼을 비활성으로 깜빡이지 않게 (상세 화면과 같은 방식).
  const { spinning, trigger: handleRefresh } = useSpinAction(loadAll);

  // 서버 목록 자체나 대상 목록(업타임, 앱, 인프라, 메트릭 임계값)을 불러오지 못했다.
  const serverFailures = [...(servers.error ? ['서버'] : []), ...servers.failed.map((item) => item.label)];
  const failedLabels = [...failedSources.map((source) => SOURCE_LABELS[source] ?? source), ...serverFailures,
    ...(bucketFailures.size > 0 ? ['업타임 기록'] : [])];
  // 상태 소스가 하나라도 실패하면 "이상 없음"을 단정할 수 없다. 이력·로그만 실패한 경우는 현재 상태 판단과 무관하다.
  const statusUnknown = serverFailures.length > 0;
  // 서버 목록을 한 번도 불러오지 못했다: 행이 없는 것은 "서버 없음"이 아니라 "모름"이다(모니터 목록도 서버 행에서 나온다).
  const noServerList = !servers.loaded;
  const monitorsUnknown = noServerList || servers.failed.some((item) => item.label === '업타임' && !item.stale);
  const timelineFailed = failedSources.includes('timeline');
  // 머리글의 갱신 표시는 모두 성공한 마지막 시각이다. 하나라도 실패하면 `갱신 실패`를 보인다.
  const refreshedAt = earliest(okAt, servers.updatedAt, bucketsAt);

  // 이력의 대상 주소(`/servers/:id/…`, 컨테이너도 서버 아래다)로 부모 서버의 이름을 붙인다.
  const withParent = useCallback((name: string, path: string) => {
    const [, section, rawId = ''] = path.split('?')[0].split('/');
    const id = decodeURIComponent(rawId);
    const parent = section === 'servers' ? servers.rows.find((row) => row.server.id === id)?.server.name : undefined;
    return parent && parent !== name ? `${parent} / ${name}` : name;
  }, [servers.rows]);

  // 살펴볼 서버: 장애·확인 필요 서버만. 대기(연결 전·일시정지)는 넣지 않는다(상태 칩의 `확인 필요` 수와 어긋나지 않게). 상태 → 이름 순.
  const attention = useMemo(() => servers.rows
    .filter((row) => row.state === 'error' || row.state === 'warn')
    .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.server.name.localeCompare(b.server.name, 'ko')), [servers.rows]);
  // 장애 수는 사이드바 배지와 같은 판정이다(대상의 장애를 센다).
  const outageCount = servers.rows.reduce((sum, row) => sum + row.issues.filter((issue) => issue.state === 'error').length, 0);
  const activeEpisodes = timeline.filter((episode) => episode.active);

  const sortedMonitors = useMemo(() => [...monitors].sort((a, b) =>
    STATE_ORDER[UPTIME_STATE_LIGHT[uptimeState(a.monitor)][0]] - STATE_ORDER[UPTIME_STATE_LIGHT[uptimeState(b.monitor)][0]]
    || a.monitor.name.localeCompare(b.monitor.name, 'ko')), [monitors]);
  if (showAllMonitors && sortedMonitors.length <= MONITOR_PREVIEW) setShowAllMonitors(false);
  const shownMonitors = showAllMonitors ? sortedMonitors : sortedMonitors.slice(0, MONITOR_PREVIEW);

  // 첫 로드에만 스켈레톤을 보인다 — 대상이 0개인 상태에서 30초마다 다시 깜빡이지 않게.
  // 모양은 실제 화면을 따른다: 요약 띠 한 상자, 그 아래 제목 줄과 헤어라인 행(섹션은 상자가 없다). 불러온 뒤 배치가 크게 바뀌지 않는다.
  if (!loadedAt || (!servers.loaded && !servers.error)) {
    return (
      <div className="page-stack" aria-busy="true">
        <PageHeader menu title="개요" />
        <p className="sr-only" role="status">개요를 불러오는 중</p>
        <div className="flex flex-col gap-section">
          <div className="h-28 rounded-lg border border-border bg-surface" />
          {['w-24', 'w-20'].map((width) => (
            <div key={width}>
              <Skeleton className={`h-4 ${width}`} />
              <div className="mt-heading border-b border-border">
                {[0, 1, 2].map((i) => <div key={i} className="flex h-12 items-center border-t border-border px-3"><Skeleton className="h-3.5 w-40 max-w-full" /></div>)}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const total = servers.rows.length;
  // 조회 실패로 0건이 된 것을 "대상 없음"으로 오인해 온보딩을 띄우지 않는다.
  const empty = total === 0 && !statusUnknown;

  return (
    <div className="page-stack">
      <PageHeader menu
        title="개요"
        titleNote={total > 0 ? `${total}개 서버` : undefined}
        // 갱신 상태는 상세 화면과 같은 RefreshStatus다. 메뉴 화면이라 데스크톱은 AppHeader로 간다.
        meta={<RefreshStatus updatedAt={refreshedAt} failed={failedLabels.length > 0} onRefresh={handleRefresh} refreshing={spinning}
          autoRefresh={autoRefresh} onAutoRefreshChange={setAutoRefresh} />}
      >
        {!empty && <ButtonLink to={SERVERS_PATH} variant="quiet">서버 전체 보기<ChevronRight /></ButtonLink>}
      </PageHeader>
      {/* 살펴볼 서버 수가 바뀔 때만 읽힌다(텍스트가 같으면 다시 알리지 않는다). */}
      <p className="sr-only" aria-live="polite">
        {noServerList ? '서버 상태 확인 불가' : `장애 ${outageCount}건, 살펴볼 서버 ${attention.length}대${statusUnknown ? ', 일부 상태 확인 불가' : ''}`}
        {failedLabels.length > 0 && ', 일부 정보 불러오지 못함'}
      </p>

      {/* 실패 문구를 담은 채 새로 생기는 role=status는 낭독기가 놓치기 쉽다. 알림은 위의 늘 있는 aria-live 문장이 맡는다. */}
      {failedLabels.length > 0 && (
        <LoadErrorBanner role="status" title="일부 모니터링 정보를 불러오지 못했습니다" message={`불러오지 못한 영역: ${failedLabels.join(', ')}`}
          onRetry={() => void retry()} retrying={retrying} />
      )}

      {empty ? (
        <section>
          <EmptyState icon={Radar} headingLevel="h2" title="아직 모니터링 대상이 없습니다"
            description="서버를 추가해 업타임, 로그, 인프라 같은 기능을 연결하세요.">
            <ButtonLink to={NEW_SERVER_PATH}>서버 추가</ButtonLink>
          </EmptyState>
        </section>
      ) : (
        <div className="flex flex-col gap-section">
          <SummaryStrip rows={servers.rows} monitors={monitors.map(({ monitor }) => monitor)}
            outageCount={outageCount} activeEpisodes={activeEpisodes} logSummary={logSummary} statusUnknown={statusUnknown}
            noServerList={noServerList} monitorsUnknown={monitorsUnknown} timelineFailed={timelineFailed} />

          <Section id="attention" label="살펴볼 서버" className="scroll-mt-5" title="살펴볼 서버" meta={statusUnknown ? null : attention.length}>
            {/* 장애·확인 필요가 없으면 그것을 말한다. 상태를 모르면 "없음"이라고 하지 않는다. */}
            {noServerList ? <Unknown text="서버 상태를 불러오지 못해 확인할 수 없음" />
              : attention.length === 0 && (statusUnknown ? <Unknown text="불러온 영역에서는 장애·확인 필요 없음" /> : (
                <div className="flex items-center gap-3 py-3">
                  <CircleCheck className="text-ok-text" />
                  <p className="type-body text-text-muted">장애·확인 필요 없음</p>
                </div>
              ))}
            {attention.length > 0 && <AttentionTable rows={attention} timeline={activeEpisodes} buckets={buckets} bucketFailures={bucketFailures} />}
          </Section>

          {/* 같은 호스트 제안(ADR 0012). 지금의 이상보다 덜 급한 정리 일이라 살펴볼 서버 다음이다. */}
          <SameHostSuggestions rows={servers.rows} />

          <div className="grid grid-cols-1 gap-x-10 gap-y-section xl:grid-cols-2">
            <Section label="최근 장애" title="최근 장애"
              meta={<><span aria-hidden="true">7일</span><span className="sr-only">{timelineFailed ? '최근 장애 확인 불가' : `최근 장애 ${timeline.length}건`}</span></>}>
              <div className="space-y-heading">
              {timelineFailed && (
                <LoadErrorBanner inline role="status" title="장애 이력을 불러오지 못했습니다"
                  message={timeline.length > 0 ? '이전에 불러온 기록입니다. 최신 기록은 확인할 수 없습니다.' : '최근 7일간의 장애 기록을 확인할 수 없습니다.'}
                  onRetry={() => void retry()} retrying={retrying} />
              )}
              {timeline.length === 0 ? (
                !timelineFailed && <p className="py-3 type-body text-text-muted">최근 7일 장애 없음</p>
              ) : (
                // 시각은 둘째 줄 오른쪽에 고정한다. 줄 끝에 이어 붙였을 때는 좁은 화면의 말줄임이 시각부터 지웠다.
                <List label="최근 장애">
                  {timeline.map((episode) => (
                    <ListRow key={`${episode.source}-${episode.targetPath}-${episode.startedAt}`} to={episode.targetPath}
                      marker={episode.active ? <StatusShape tone="error" /> : <ResolvedMark />}
                      title={episode.active ? episodeTitle(episode) : <span className="text-text-muted">{episodeTitle(episode)}</span>}
                      trailing={episode.active
                        ? <span className="type-label-sm text-crit-text">진행 중 · {formatDuration(episode.durationSec)}</span>
                        : `해결 · ${formatDuration(episode.durationSec)}`}
                      detail={withParent(episode.targetName, episode.targetPath)} detailSize="caption"
                      trailingDetail={formatIncidentTime(episode.startedAt)} />
                  ))}
                </List>
              )}
              </div>
            </Section>

            <Section label="업타임 모니터" title="업타임 모니터" meta={monitorsUnknown ? '24시간' : `24시간 · ${monitors.length}개`}>
              {monitorsUnknown && monitors.length === 0 ? <Unknown text="업타임 모니터를 불러오지 못해 확인할 수 없음" /> : monitors.length === 0 ? (
                <p className="py-3 type-body text-text-muted">업타임 모니터 없음</p>
              ) : (
                <div>
                  <List label="업타임 모니터">
                    {shownMonitors.map(({ monitor, row }) => (
                      <MonitorRow key={monitor.id} monitor={monitor} row={row} buckets={buckets[monitor.id]} bucketsFailed={bucketFailures.has(monitor.id)} />
                    ))}
                  </List>
                  {sortedMonitors.length > MONITOR_PREVIEW && (
                    <div className="list-more max-w-186">
                      <ListMore expanded={showAllMonitors} onToggle={() => setShowAllMonitors((value) => !value)}
                        label={showAllMonitors ? '앞의 6개만 보기' : `모니터 ${sortedMonitors.length}개 모두 보기`} />
                    </div>
                  )}
                </div>
              )}
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}

/** 목록 행의 공통 모양(G안): 위 헤어라인, hover 채움, 둥근 hover. 목록의 맨 아래 선은 감싼 ul이 긋는다. */
const ROW = 'grid min-h-12 items-center gap-3 rounded-md border-t border-border px-3 text-text transition-colors hover:bg-surface-hover';

/** 조회 실패로 판단할 수 없는 자리. 다시 시도는 페이지 위 배너가 맡는다. */
function Unknown({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <RefreshCwOff className="text-attn-text" />
      <p className="type-body text-text-muted">{text}</p>
    </div>
  );
}

function ResolvedMark() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0">
      <circle cx="5" cy="5" r="4" fill="none" stroke="var(--text-faint)" strokeWidth="1.4" />
    </svg>
  );
}

function SummaryStrip({ rows, monitors, outageCount, activeEpisodes, logSummary, statusUnknown, noServerList, monitorsUnknown, timelineFailed }: {
  rows: ServerRow[];
  monitors: UptimeMonitor[];
  outageCount: number;
  activeEpisodes: TimelineIncident[];
  logSummary: LogServiceSummary[] | null;
  /** 대상 목록 가운데 하나라도 불러오지 못했다. 정상·장애 수를 단정하지 않는다. */
  statusUnknown: boolean;
  noServerList: boolean;
  monitorsUnknown: boolean;
  timelineFailed: boolean;
}) {
  const measured = monitors.filter((monitor) => monitor.uptime !== undefined);
  const avgUptime = measured.length ? measured.reduce((sum, m) => sum + (m.uptime ?? 0), 0) / measured.length : undefined;
  const longest = activeEpisodes.reduce((max, episode) => Math.max(max, episode.durationSec), 0);
  const errorTotal = logSummary?.reduce((sum, s) => sum + s.error, 0);
  const hourly = hourlyErrors(logSummary ?? []);

  return (
    <section aria-label="요약" className="grid divide-y divide-border rounded-lg border border-border bg-surface sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4 xl:divide-x">
      {/* 조회에 실패한 칸은 0이나 "없음"이 아니라 `-`와 `확인 불가`다. 일부만 실패하면 확인된 수만 보인다. */}
      <ServersTile rows={rows} statusUnknown={statusUnknown} noServerList={noServerList} />
      {/* 선 그래프를 두지 않는다: 축 표시 없이 하한을 99%로 잡아 0.1%p 차이가 급락으로 그려졌다. 시간별 결과는 아래 업타임 모니터의 띠가 보인다. */}
      <Tile label="평균 업타임"
        value={monitorsUnknown || avgUptime === undefined ? '-' : <>{avgUptime.toFixed(2)}<span className="type-stat text-text-faint">%</span></>}
        foot={monitorsUnknown ? '확인 불가' : `24시간 · 모니터 ${monitors.length}개`}
      />
      <Tile label="활성 장애"
        value={statusUnknown ? '-' : <span className={outageCount > 0 ? 'text-crit-text' : undefined}>{outageCount}<span className="type-stat text-text-faint">건</span></span>}
        foot={outageFoot(statusUnknown, outageCount, longest, timelineFailed)}
      />
      <Tile label={<Link to={ALL_LOGS_PATH} className="inline-flex min-h-11 items-center link-underline sm:min-h-0">오류 로그</Link>}
        value={errorTotal === undefined ? '-' : <>{errorTotal}<span className="type-stat text-text-faint">건</span></>}
        chart={hourly.some((n) => n > 0) && <Bars values={hourly} />}
        foot={errorTotal === undefined ? '확인 불가' : `24시간 · 최근 1시간 ${hourly[hourly.length - 1] ?? 0}건`}
      />
    </section>
  );
}

/** 정상 서버 칸. 일부를 모르면 정상 수는 `-`이고 확인된 장애·확인 필요·대기 수만 남긴다. 서버 목록을 모르면 전부 확인 불가다. */
function ServersTile({ rows, statusUnknown, noServerList }: { rows: ServerRow[]; statusUnknown: boolean; noServerList: boolean }) {
  const count = (tone: StatusTone) => rows.filter((row) => row.state === tone).length;
  if (noServerList) return <Tile label="정상 서버" value="-" foot="확인 불가" />;
  return (
    <Tile label="정상 서버"
      value={<>{statusUnknown ? '-' : count('healthy')}<span className="type-stat text-text-faint"> / {rows.length}</span></>}
      foot={<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {(['error', 'warn', 'idle'] as const).filter((tone) => !statusUnknown || count(tone) > 0).map((tone) => <ToneCount key={tone} tone={tone} n={count(tone)} />)}
        {statusUnknown && <span>일부 확인 불가</span>}
      </span>}
    />
  );
}

/** 활성 장애 칸의 아래 줄. 상태를 모르면 "없음"이라 하지 않고, 장애가 있는데 경과를 모르면 그렇다고 쓴다. */
function outageFoot(statusUnknown: boolean, outageCount: number, longest: number, timelineFailed: boolean): string {
  if (statusUnknown) return '확인 불가';
  if (outageCount === 0) return '진행 중 장애 없음';
  if (longest > 0) return `최장 ${formatDuration(longest)} 경과`;
  return timelineFailed ? '경과 시간 확인 불가' : '';
}

/** 요약 띠의 칸. 글자는 공용 Stat이다(라벨 → 값 4px, 보조 줄은 고정폭 숫자). */
function Tile({ value, foot, ...stat }: Omit<Parameters<typeof Stat>[0], 'detail'> & { foot: Parameters<typeof Stat>[0]['detail'] }) {
  // 값과 단위(`99.80%`, `6 / 13`)는 한 덩어리다. Stat의 값 줄은 값과 옆 조작 사이를 띄우므로 하나로 감싼다.
  return <div className="min-w-0 px-5 py-4"><Stat {...stat} value={<span className="tabular-nums">{value}</span>} detail={foot} /></div>;
}

function ToneCount({ tone, n }: { tone: StatusTone; n: number }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${n > 0 ? STATE_TEXT[tone] : 'text-text-faint'}`}>
      <StatusShape tone={tone} size={8} />{STATE_LABEL[tone]} {n}
    </span>
  );
}

/** 24시간 시간별 오류 로그 수(오래된 것부터 24칸). 서버는 빈 시간을 주지 않는다. */
function hourlyErrors(summaries: LogServiceSummary[]): number[] {
  const hour = 3_600_000;
  const now = Math.floor(Date.now() / hour) * hour;
  const counts = Array.from({ length: 24 }, () => 0);
  for (const summary of summaries) for (const bucket of summary.buckets) {
    const slot = 23 - Math.round((now - Math.floor(Date.parse(bucket.time) / hour) * hour) / hour);
    if (slot >= 0 && slot < 24) counts[slot] += bucket.error;
  }
  return counts;
}

/** 시간별 오류 로그 수. 로그 화면의 error 막대(ServiceLogsTab)와 같은 crit로 칠한다(로그 레벨 색, DESIGN §1.5). */
function Bars({ values }: { values: number[] }) {
  const max = Math.max(...values, 1);
  const w = 90 / values.length;
  return (
    <svg width="90" height="24" viewBox="0 0 90 24" aria-hidden="true" className="shrink-0">
      {values.map((v, i) => {
        const h = v > 0 ? Math.max(2, (v / max) * 24) : 0;
        return <rect key={i} x={i * w} y={24 - h} width={w - 1} height={h} fill="var(--crit)" />;
      })}
    </svg>
  );
}

function AttentionTable({ rows, timeline, buckets, bucketFailures }: {
  rows: ServerRow[];
  timeline: TimelineIncident[];
  buckets: Buckets;
  bucketFailures: ReadonlySet<string>;
}) {
  const cols = 'grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,12rem)_6rem_minmax(0,1fr)_4.5rem_15.5rem]';
  return (
    <div>
      <div aria-hidden="true" className={`hidden gap-4 px-3 pb-2 type-label-sm text-text-faint md:grid ${cols}`}>
        <span>서버</span><span>상태</span><span>원인</span><span>경과</span>
        {/* 숫자와 띠 모두 가장 나쁜 모니터 기준이다(서버 상태와 같은 최악 기준). 무엇의 업타임인지 열 머리 글자가 말한다.
            예전의 설명 툴팁은 aria-hidden 머리 줄 안이라 키보드·터치로 열 수 없었다. */}
        <span>최저 업타임 · 24시간</span>
      </div>
      <ul className="border-b border-border">
        {rows.map((row) => {
          // 표는 경과 열이 지속 시간을 말하므로 원인에 `, 6분째`를 붙이지 않는다. 경과 열이 없는 좁은 화면의 둘째 줄만 붙인다.
          const causeOf = (withElapsed: boolean) => row.issues.length > 0
            ? row.issues.map((issue) => `${issue.name === row.server.name ? '' : `${issue.name} `}${issue.detail}${withElapsed && issue.elapsed ? `, ${issue.elapsed}째` : ''}${issue.threshold !== undefined ? ` · 기준 ${issue.threshold}%` : ''}`).join(' · ')
            : row.cause?.text ?? '';
          const episodes = timeline.filter((episode) => episode.targetPath.startsWith(serverPrefix(row.server.id)));
          const longest = episodes.reduce((max, episode) => Math.max(max, episode.durationSec), 0);
          // 진행 중 업타임 장애를 누가 맡았는지 흐린 글자로만 보인다. 확인 버튼은 상세에만 둔다(목록에서 실수로 누르지 않게).
          // 맡지 않은 장애는 `확인 안 됨`이 아니라 `맡은 사람 없음`이다: 바로 옆 상태 열의 `확인 필요`와 같은 상태로 읽혔다(DESIGN.md §4.13).
          const outages = episodes.filter((episode) => episode.id !== undefined);
          const ackNote = outages.length === 0 ? '' : outages.every((episode) => episode.ack) ? `${outages[0].ack?.by} 확인` : '맡은 사람 없음';
          const series = row.targets.monitors.map((monitor) => buckets[monitor.id]).filter(Boolean);
          const seriesFailed = row.targets.monitors.some((monitor) => bucketFailures.has(monitor.id));
          const hasUptime = seriesFailed || series.length > 0 || row.uptime !== undefined;
          const uptime = <>
            {seriesFailed ? <BucketsFailed /> : series.length > 0 && <UptimeStrip buckets={worstBuckets(series)} className="w-24 md:w-45" />}
            {row.uptime !== undefined && <span className="tabular-nums type-caption text-text-muted"><span className="sr-only">가장 낮은 모니터 업타임 </span>{row.uptime.toFixed(2)}%</span>}
          </>;
          return (
            <li key={row.server.id}>
              <Link to={serverPath(row.server.id)} className={`${ROW} gap-4 py-2 md:py-0 ${cols}`}>
                <span className="flex min-w-0 items-center gap-lead">
                  <StatusShape tone={row.state} />
                  <span className="min-w-0">
                    <span className="block truncate type-label">{row.server.name}</span>
                    {/* 둘째 줄은 이름 아래 4px, 12/18이다(§3.7 항목 안 간격). */}
                    <span className="mt-intra block truncate type-caption-stack text-text-muted md:hidden">{causeOf(true)}{ackNote && <span className="text-text-faint"> · {ackNote}</span>}</span>
                    {/* 좁은 화면에서도 업타임은 띠와 함께 보인다(§0). 열 대신 셋째 줄이다. */}
                    {hasUptime && <span className="mt-intra flex items-center gap-lead md:hidden">{uptime}</span>}
                  </span>
                </span>
                <span className={`type-label ${STATE_TEXT[row.state]}`}>{STATE_LABEL[row.state]}</span>
                <span className="hidden truncate type-body text-text-muted md:block">{causeOf(false)}{ackNote && <span className="text-text-faint"> · {ackNote}</span>}</span>
                <span className="hidden tabular-nums type-body text-text-muted md:block">{longest > 0 ? formatDuration(longest) : '-'}</span>
                <span className="hidden items-center gap-lead md:flex">{uptime}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 업타임 기록(띠) 조회가 실패한 자리. 띠가 조용히 사라지면 기록이 없는 모니터와 구분되지 않는다. */
function BucketsFailed() {
  return <span className="type-caption text-attn-text">기록 불러오지 못함</span>;
}

/**
 * 업타임 모니터 한 줄(공용 ListRow): 첫 줄은 이름과 띠·업타임, 둘째 줄은 서버와 응답 시간이다.
 * 띠는 어느 폭에서나 업타임 숫자 옆에 있다(예전에는 640px 미만에서 띠를 숨겼다).
 */
function MonitorRow({ monitor, row, buckets, bucketsFailed }: {
  monitor: UptimeMonitor; row: ServerRow; buckets?: ServiceHistoryPoint[]; bucketsFailed: boolean;
}) {
  const state = uptimeState(monitor);
  const [tone, label] = UPTIME_STATE_LIGHT[state];
  // 띠는 넓으면 업타임 옆, 휴대폰은 둘째 줄이다(첫 줄에 두면 320px에서 이름이 여섯 글자만 남았다). 한쪽만 보인다.
  const strip = (show: string, width: string) => (bucketsFailed || buckets) &&
    <span className={show}>{bucketsFailed ? <BucketsFailed /> : buckets && <UptimeStrip buckets={buckets} className={width} />}</span>;
  return (
    <ListRow to={monitorPath(row.server.id, monitor.id)} marker={<StatusShape tone={tone} label={label} />}
      title={monitor.name}
      trailing={<span className="flex items-center gap-3">
        {strip('hidden sm:flex', 'w-36')}
        <span className="w-14 text-right">{monitor.uptime === undefined ? '-' : `${monitor.uptime.toFixed(2)}%`}</span>
      </span>}
      detail={row.server.name} detailSize="caption"
      // 상태는 앞의 모양이 말한다. 정상 응답이 없으면(실패·일시정지·대기) `-`다.
      trailingDetail={<span className="flex items-center gap-3">
        {strip('flex sm:hidden', 'w-24')}
        <span className="w-14 text-right">{state === 'up' && monitor.responseTime !== undefined
          ? `${Math.round(monitor.responseTime)} ms`
          : <><span aria-hidden="true">-</span><span className="sr-only">응답 시간 없음</span></>}</span>
      </span>} />
  );
}
