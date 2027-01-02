import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ButtonLink, ContainerName, EmptyState, LoadErrorBanner, NoValue, PageHeader, RefreshStatus, Section, StatCard } from '../../components/common';
import { Skeleton } from '../../components/skeleton';
import { ResolvedMark, StatusShape } from '../../components/common/StatusShape';
import { STATUS_TEXT, type StatusTone } from '../../components/common/statusTone';
import { AdminOnly, useIsAdmin } from '../../contexts/AuthContext';
import { api, type LogServiceSummary, type TimelineIncident, type UptimeMonitor } from '../../services/api';
import { formatDuration, formatIncidentTime } from '../../utils/incidentFormat';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { useSpinAction } from '../../hooks/useSpinAction';
import { ALL_LOGS_PATH, NEW_SERVER_PATH, SERVERS_PATH, monitorPath, serverPath } from '../../features/servers/serverPaths';
import { STATE_LABEL, outagesPath, withThreshold, type ServerRow } from '../../features/servers/serverStatus';
import { partialFailureMessage, useServers } from '../../features/servers/useServers';
import { SameHostSuggestions } from '../../features/servers/components/SameHostSuggestions';
import { uptimeFigure } from '../../features/uptime/monitorKind';
import { useMonitorBuckets } from '../../features/uptime/useMonitorBuckets';
import { UPTIME_STATE_LIGHT, uptimeState } from '../../features/uptime/uptimeState';
import { lastIncident, useIncidentMoment } from '../../features/incidents/useIncidentMoment';
import { ackNote, incidentTone } from '../../features/incidents/ackText';
import { CircleCheck, Plus, Radar, RefreshCwOff } from 'lucide-react';
import { HeroResponseCard, type HeroPeriod } from './HeroResponseCard';
import { MonitorsCard } from './MonitorsCard';
import { pickHero } from './heroMonitor';

/** 최근 장애 목록에 보이는 수. */
const TIMELINE_LIMIT = 6;
/** 이력을 한 번에 받는 수. 보이는 여섯 건만 받으면 오래 이어지는 장애가 새 장애에 밀려 경과 시간과 목록에서 사라졌다. 이만큼 왔으면 더 있을 수 있다. */
const TIMELINE_FETCH = 100;

const SOURCE_LABELS: Record<string, string> = { timeline: '장애 이력', logs: '오류 로그' };
const STATE_ORDER: Record<StatusTone, number> = { error: 0, warn: 1, idle: 2, healthy: 3 };
const MONITOR_ORDER: Record<StatusTone, number> = { error: 0, warn: 1, healthy: 2, idle: 3 };

const serverPrefix = (id: string) => `${serverPath(id)}/`;
/** 모두 있을 때 가장 이른 시각. 하나라도 없으면 null(아직 다 불러온 적이 없다). */
const earliest = (times: (Date | null)[]) => (times.every(Boolean) ? (times as Date[]).reduce((a, b) => (a < b ? a : b)) : null);

/**
 * 수치 카드 줄(DESIGN.md §4.8). 사이드바가 있는 `lg`부터는 카드 셋이 한 줄이고, `xl`부터는 셋째 카드가 아래 줄의 오른쪽 열과 같은 세로선에 선다.
 * 사이드바가 없으면 `정상 서버`까지 넷이 2×2다.
 */
const CARDS = 'grid grid-cols-2 gap-tile lg:grid-cols-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_22rem]';
/**
 * 주인공 줄과 두 목록이 같은 두 열이다: 오른쪽 열 352px가 같은 x에서 시작한다(시안). 카드 사이는 16px, 목록 사이는 40px라
 * 왼쪽 열의 끝만 다르다. `xl` 미만에서는 위아래로 쌓는다.
 */
const COLUMNS = 'grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_22rem]';

export function OverviewPage() {
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<TimelineIncident[]>([]);
  const [logSummary, setLogSummary] = useState<LogServiceSummary[] | null>(null);
  // 주인공 차트의 기간은 다른 화면처럼 주소(range)에 둔다. 새로고침과 뒤로 가기에서 보던 기간이 남는다.
  const [params, setParams] = useLiveSearchParams();
  const period: HeroPeriod = (['6h', '24h'] as const).find((value) => value === params.get('range')) ?? '1h';
  const setPeriod = (value: HeroPeriod) => setParams((current) => { current.set('range', value); return current; });
  // loadedAt: 이력·로그 조회가 한 번 끝났다(성공이든 실패든, 스켈레톤을 거둔다). okAt: 둘 다 마지막으로 성공한 시각.
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [okAt, setOkAt] = useState<Date | null>(null);
  const [retrying, setRetrying] = useState(false);
  // 마지막 조회를 사람이 시작했나(첫 조회, 새로고침, 다시 시도). 30초 자동 갱신이면 false다.
  const [byUser, setByUser] = useState(true);
  const [bannerOn, setBannerOn] = useState(false);
  const pendingLoad = useRef<Promise<void> | null>(null);
  const isAdmin = useIsAdmin();
  // 서버와 직접 대상의 상태는 서버 목록과 같은 훅과 판정을 쓴다. 따로 계산하면 개요와 서버 목록이 어긋난다.
  // 오류 로그는 요약 띠의 시간별 막대까지 필요해 아래 load가 직접 불러온다(서버별 합계만 주는 훅의 로그 요약은 끈다).
  const servers = useServers({ logSummary: false, includeDocker: true });
  const { poll, refresh: refreshServers } = servers;

  const monitors = useMemo(() => servers.rows.flatMap((row) => row.targets.monitors.map((monitor) => ({ monitor, row }))), [servers.rows]);
  const { buckets, failed: bucketFailures, updatedAt: bucketsAt, reload: reloadBuckets, loadedRange: bucketsRange } = useMonitorBuckets(monitors.map(({ monitor }) => monitor.id));
  // 주인공 차트: 24시간은 띠의 버킷을 그대로 쓰고(요청 없음), 1·6시간만 그 기간의 묶음 조회 하나를 더 한다. 갱신마다 요청은 많아야 둘이다.
  // 비교 선을 같은 기간 평균으로 고르려고 체크 중인 모든 모니터를 받는다.
  const activeIds = monitors.filter(({ monitor }) => monitor.isActive).map(({ monitor }) => monitor.id);
  const heroData = useMonitorBuckets(period === '24h' ? [] : activeIds, period);
  const reloadHero = heroData.reload;

  const load = useCallback(() => {
    // 다시 시도와 수동·자동 갱신이 겹쳐도 같은 조회가 끝나기를 기다린다.
    if (pendingLoad.current) return pendingLoad.current;
    pendingLoad.current = (async () => {
      const [timelineResult, logResult] = await Promise.allSettled([api.getIncidentTimeline(7, TIMELINE_FETCH), api.getLogSummary()]);
      const failed: string[] = [];
      if (timelineResult.status === 'fulfilled') setTimeline(timelineResult.value ?? []); else failed.push('timeline');
      if (logResult.status === 'fulfilled') setLogSummary(logResult.value ?? []); else failed.push('logs');
      setFailedSources(failed);
      setLoadedAt(new Date());
      if (failed.length === 0) setOkAt(new Date());
    })().finally(() => { pendingLoad.current = null; });
    return pendingLoad.current;
  }, []);
  const loadAll = useCallback(() => Promise.all([load(), refreshServers(), reloadBuckets(), reloadHero()]).then(() => undefined), [load, refreshServers, reloadBuckets, reloadHero]);

  const retry = async () => {
    setByUser(true);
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
  useAutoRefresh(() => { setByUser(false); void load(); poll(); void reloadBuckets(); void reloadHero(); }, 30_000, autoRefresh);
  // 직접 누른 새로고침만 아이콘을 돌린다 — 30초 자동 갱신마다 버튼을 비활성으로 깜빡이지 않게 (상세 화면과 같은 방식).
  const { spinning, trigger: handleRefresh } = useSpinAction(() => { setByUser(true); void loadAll(); });

  // 서버 목록 자체나 대상 목록(업타임, 앱, 인프라, 메트릭 임계값)을 불러오지 못했다.
  const serverFailures = [...(servers.error ? ['서버'] : []), ...servers.failed.map((item) => item.label)];
  // 개요가 직접 불러오는 것. 이전에 불러온 기록을 보이고 있으면 stale이다.
  const ownFailures = [
    ...failedSources.map((source) => ({ label: SOURCE_LABELS[source] ?? source, stale: source === 'timeline' ? timeline.length > 0 : logSummary !== null })),
    ...(bucketFailures.size > 0 ? [{ label: '업타임 기록', stale: false }] : []),
    ...(period !== '24h' && heroData.failed.size > 0 ? [{ label: '응답 시간', stale: heroData.loadedRange === period }] : []),
  ];
  const failing = serverFailures.length > 0 || ownFailures.length > 0;
  // 상태 소스가 하나라도 실패하면 "이상 없음"을 단정할 수 없다. 이력·로그만 실패한 경우는 현재 상태 판단과 무관하다.
  const statusUnknown = serverFailures.length > 0;
  // 서버 목록을 한 번도 불러오지 못했다: 행이 없는 것은 "서버 없음"이 아니라 "모름"이다(모니터 목록도 서버 행에서 나온다).
  const noServerList = !servers.loaded;
  const monitorsUnknown = noServerList || servers.failed.some((item) => item.label === '업타임' && !item.stale);
  const timelineFailed = failedSources.includes('timeline');
  // 머리글의 갱신 표시는 모두 성공한 마지막 시각이다. 하나라도 실패하면 `갱신 실패`를 보인다.
  // 모니터가 없으면 기록 조회도 없다.
  const refreshedAt = earliest([okAt, servers.updatedAt, ...(monitors.length > 0 ? [bucketsAt] : []), ...(period !== '24h' && activeIds.length > 0 ? [heroData.updatedAt] : [])]);

  // 실패 배너는 첫 조회와 사람이 누른 새로고침·다시 시도에서만 새로 생긴다. 자동 갱신이 실패하면 머리말의 `갱신 실패`가 알리고,
  // 본문을 92px 밀어내는 배너를 30초마다 끼워 넣지 않는다. 한 번 생긴 배너는 실패가 풀릴 때까지 남는다.
  if (!failing && bannerOn) setBannerOn(false);
  if (failing && !bannerOn && byUser) setBannerOn(true);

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
  // 규칙 위반(source `rule`)은 최근 장애 목록에만 든다. 요약 띠와 살펴볼 서버는 서버 판정(issues)이 이미 센다.
  // 경과 시간은 센 장애(위 outageCount)의 것만 쓴다: 세지 않은 장애의 시간이 붙으면 수와 시간이 서로 다른 장애를 말한다.
  const outagePaths = new Set(servers.rows.flatMap((row) => row.issues.filter((issue) => issue.state === 'error').map((issue) => issue.to)));
  const activeEpisodes = [
    ...timeline.filter((episode) => episode.source !== 'rule'),
    // 이력이 실패했거나 받은 범위 밖이면 모니터 목록이 가진 진행 중 장애로 채운다.
    ...monitors.flatMap(({ monitor, row }) => monitor.activeIncident ? [{ ...monitor.activeIncident, targetPath: monitorPath(row.server.id, monitor.id) }] : [])
      .filter((incident) => !timeline.some((episode) => episode.active && episode.targetPath === incident.targetPath)),
  ].filter((episode) => episode.active && outagePaths.has(episode.targetPath));
  // 최근 장애: `살펴볼 서버`가 이미 말한 진행 중 장애는 뺀다. 규칙 위반은 확인하는 화면으로 가는 길이라 남기고, 조회가 일부 실패해
  // 서버 행에 없는 장애도 남는다. 진행 중인 것을 먼저 담고 남는 줄을 끝난 장애로 채운다. 순서는 받은 그대로 새것부터다.
  const listed = timeline.filter((episode) => !episode.active || episode.source === 'rule' || !outagePaths.has(episode.targetPath));
  const shownEpisodes = new Set([...listed.filter((episode) => episode.active), ...listed.filter((episode) => !episode.active)].slice(0, TIMELINE_LIMIT));
  const recent = listed.filter((episode) => shownEpisodes.has(episode));

  // 업타임 모니터 카드: 장애가 먼저, 지금 체크하지 않는 모니터(일시정지·점검·대기)가 맨 뒤, 같은 칸 안은 이름순.
  const sortedMonitors = useMemo(() => [...monitors].sort((a, b) =>
    MONITOR_ORDER[UPTIME_STATE_LIGHT[uptimeState(a.monitor)][0]] - MONITOR_ORDER[UPTIME_STATE_LIGHT[uptimeState(b.monitor)][0]]
    || a.monitor.name.localeCompare(b.monitor.name, 'ko')), [monitors]);
  const hero = pickHero(monitors.map(({ monitor }) => monitor));
  const heroRow = monitors.find(({ monitor }) => monitor.id === hero?.id)?.row;
  const heroServerId = heroRow?.server.id;
  // 주인공의 장애: 진행 중 장애(모니터 목록) + 최근 장애 이력에서 이 모니터의 끝난 장애. 띠와 이름표 `장애`가 된다.
  const heroEpisodes = !hero || !heroServerId ? [] : [
    ...(hero.activeIncident?.active && hero.status === 'unhealthy' ? [hero.activeIncident] : []),
    ...timeline.filter((episode) => !episode.active && episode.source === 'uptime' && episode.targetPath === monitorPath(heroServerId, hero.id)),
  ];
  const heroTarget = useIncidentMoment(heroRow, lastIncident(heroEpisodes, period));
  const heroIncidents = heroEpisodes.map((episode) => ({ id: `${episode.startedAt}`, name: hero!.name, startedAt: episode.startedAt, endedAt: episode.endedAt }));
  const heroBuckets = period === '24h' ? (bucketsRange === '24h' && bucketFailures.size === 0 ? buckets : undefined)
    : heroData.loadedRange === period ? heroData.buckets : undefined;
  const heroFailed = period === '24h' ? bucketFailures.size > 0 : heroData.failed.size > 0;
  const heroAt = period === '24h' ? bucketsAt : heroData.updatedAt;

  // 첫 로드에만 스켈레톤을 보인다 — 대상이 0개인 상태에서 30초마다 다시 깜빡이지 않게.
  const loading = !loadedAt || (!servers.loaded && !servers.error);
  const total = servers.rows.length;
  // 조회 실패로 0건이 된 것을 "대상 없음"으로 오인해 온보딩을 띄우지 않는다.
  const empty = !loading && total === 0 && !statusUnknown;

  // 늘 같은 자리에 있는 낭독 문장 하나. 불러오는 동안과 불러온 뒤에 글자만 바뀐다(새로 생기는 live 영역은 읽히지 않기 쉽다).
  // 살펴볼 서버 수나 실패가 바뀔 때만 읽힌다(텍스트가 같으면 다시 알리지 않는다).
  const live = loading ? '개요를 불러오는 중'
    : noServerList ? '서버 상태 확인 불가'
    : `장애 ${outageCount}건, 살펴볼 서버 ${attention.length}대${statusUnknown ? ', 일부 상태 확인 불가' : failing ? ', 일부 정보 확인 불가' : ''}`;

  // 배너 하나가 무엇을 모르는지 모두 말한다. 서버 목록이 실패하면 서버 목록 화면과 같은 제목과 원인이다.
  const partial = partialFailureMessage([...servers.failed, ...ownFailures]);
  const banner = servers.error
    ? { title: noServerList ? '서버 목록을 불러오지 못했습니다' : '서버 목록을 새로 불러오지 못했습니다',
      message: [noServerList ? servers.error : `이전에 불러온 정보입니다. ${servers.error}`, partial].filter(Boolean).join(' ') }
    : { title: '일부 정보를 불러오지 못했습니다', message: partial };

  return (
    <div className="page-stack" aria-busy={loading || undefined}>
      <PageHeader menu
        title="개요"
        // 갱신 상태는 상세 화면과 같은 RefreshStatus다. 메뉴 화면이라 데스크톱은 AppHeader로 간다. 불러오는 동안은 같은 폭의 자리다.
        // 서버가 없음을 확인했으면 갱신할 것이 없다: 첫 행동(서버 추가)보다 조작 줄이 먼저 보이지 않게 숨긴다.
        meta={loading ? <Skeleton className="h-4 w-36" /> : empty && !failing ? undefined : <RefreshStatus updatedAt={refreshedAt} failed={failing} onRefresh={handleRefresh} refreshing={spinning}
          autoRefresh={autoRefresh} onAutoRefreshChange={setAutoRefresh} />}
      />
      <p className="sr-only" role="status">{live}</p>

      {loading ? <OverviewSkeleton /> : (
        <>
          {/* 실패 문구를 담은 채 새로 생기는 role=status는 낭독기가 놓치기 쉽다. 알림은 위의 늘 있는 낭독 문장이 맡는다. */}
          {bannerOn && <LoadErrorBanner role="status" title={banner.title} message={banner.message} onRetry={() => void retry()} retrying={retrying} />}

          {empty ? (
            <section>
              {/* 서버 추가는 관리자만 한다(읽기 전용 계정의 /servers/new는 목록으로 돌아간다). 문구는 서버 목록의 빈 상태와 같다. */}
              <EmptyState icon={Radar} headingLevel="h2" title="아직 서버가 없습니다"
                description={isAdmin ? '서버를 추가하면 업타임을 모니터링하고 로그와 메트릭을 수집할 수 있습니다.' : '관리자가 서버를 추가하면 여기에 상태가 보입니다.'}>
                <AdminOnly><ButtonLink to={NEW_SERVER_PATH}><Plus />서버 추가</ButtonLink></AdminOnly>
              </EmptyState>
            </section>
          ) : (
            <div className="flex flex-col gap-summary">
              {/* '지금 상태' 덩어리: 수치 카드 줄 → 주인공 줄(사이 16px). 그 아래 40px 뒤에 제목 있는 구역이 온다(§3.7 summary). */}
              <div className="flex flex-col gap-tile">
                <SummaryCards rows={servers.rows} monitors={monitors}
                  outageCount={outageCount} activeEpisodes={activeEpisodes} logSummary={logSummary} statusUnknown={statusUnknown}
                  noServerList={noServerList} monitorsUnknown={monitorsUnknown} />
                {/* 모니터가 하나도 없으면 주인공 줄을 그리지 않는다. 모니터 목록을 모르면 업타임 카드가 그렇다고 말한다. */}
                {(monitors.length > 0 || monitorsUnknown) && (
                  <div className={`${COLUMNS} gap-tile`}>
                    {monitors.length > 0 ? (
                      <HeroResponseCard hero={hero} monitors={monitors.map(({ monitor }) => monitor)} period={period} onPeriodChange={setPeriod}
                        buckets={heroBuckets} failed={heroFailed} incidents={heroIncidents} now={(heroAt ?? loadedAt)?.getTime() ?? 0} target={heroTarget} />
                    ) : <div className="p-4 surface-card sm:p-5"><h2 className="mb-label flex min-h-10 items-center type-card-title text-text-muted">체크 응답 시간</h2><Unknown text="업타임 모니터를 불러오지 못해 응답 시간을 확인할 수 없음" /></div>}
                    <MonitorsCard monitors={sortedMonitors.map(({ monitor, row }) => ({ monitor, serverId: row.server.id }))}
                      buckets={buckets} failed={bucketFailures} unknown={monitorsUnknown} />
                  </div>
                )}
              </div>

              {/* 두 목록은 카드 없이 바탕 위의 두 열이고 첫 행의 위치가 같다(열 머리 줄을 따로 두지 않는다, 진단 F1). */}
              <div className={`${COLUMNS} gap-x-summary gap-y-section`}>
                <Section id="attention" className="scroll-mt-5" title="살펴볼 서버" meta={statusUnknown ? null : `${attention.length}대`}>
                  {/* 장애·확인 필요가 없으면 그것을 말한다. 상태를 모르면 "없음"이라고 하지 않는다. */}
                  {noServerList ? <Unknown row text="서버 상태를 불러오지 못해 확인할 수 없음" />
                    : attention.length === 0 && (statusUnknown ? <Unknown row text="불러온 정보에는 장애·확인 필요 서버 없음" /> : (
                      <div className="flex items-center gap-3 border-t border-border py-3">
                        <CircleCheck className="text-ok-text" />
                        <p className="type-body text-text-muted">장애·확인 필요 서버 없음</p>
                      </div>
                    ))}
                  {attention.length > 0 && <AttentionList rows={attention} timeline={activeEpisodes} />}
                </Section>

                <Section title="최근 장애"
                  meta={<><span aria-hidden="true">7일</span><span className="sr-only">{timelineFailed ? '7일, 확인 불가'
                    : `7일간 ${listed.length > recent.length ? '최근 ' : ''}${recent.length}건`}</span></>}>
                  <div className="space-y-heading">
                    {/* 다시 시도는 페이지 위 배너 하나가 맡는다(같은 버튼이 둘이었다). 기록이 없으면 제목만으로 충분하다. */}
                    {timelineFailed && (
                      <LoadErrorBanner inline role="status" title="장애 이력을 불러오지 못했습니다"
                        message={timeline.length > 0 ? '이전에 불러온 기록입니다. 최신 기록은 확인할 수 없습니다.' : undefined} />
                    )}
                    {recent.length === 0 ? (
                      !timelineFailed && <p className="border-t border-border py-3 type-body text-text-muted">{timeline.length > 0 ? '진행 중인 장애 외에는 ' : ''}최근 7일 장애 없음</p>
                    ) : (
                      <ul aria-label="최근 장애">
                        {/* 규칙 위반도 든다: 행은 그 장애 화면(확인하는 곳)으로 가고, 모양은 규칙 심각도다(경고는 `확인 필요` 세모, incidentTone).
                            장애 메시지는 행에 쓰지 않는다: 행이 가는 대상 페이지가 말한다(§4.8). */}
                        {recent.map((episode) => {
                          const tone = incidentTone(episode).tone;
                          const target = episode.rule ? `${episode.targetName} / ${episode.rule}` : withParent(episode.targetName, episode.targetPath);
                          return (
                            <li key={`${episode.source}-${episode.targetPath}-${episode.startedAt}`}>
                              <Link to={episode.targetPath} className={`${ROW} grid-cols-[auto_minmax(0,1fr)_auto]`}>
                                <span className="flex h-5 min-w-5 items-center justify-center">{episode.active ? <StatusShape tone={tone} /> : <ResolvedMark />}</span>
                                <span className={`min-w-0 wrap-anywhere ${episode.active ? 'type-label text-text' : 'type-body text-text-muted'}`}><ContainerName wrap name={episode.source === 'docker' ? episode.targetName : undefined} text={target} /></span>
                                {/* 오른쪽 12/16 글자를 2px 내려 이름(13/20)과 기준선을 맞춘다(행은 위 정렬). */}
                                {episode.active
                                  ? <span className={`whitespace-nowrap pt-0.5 type-label-sm tabular-nums ${STATUS_TEXT[tone]}`}>{episode.source === 'rule' ? '발동 중' : '진행 중'} {formatDuration(episode.durationSec)}</span>
                                  : <span className="whitespace-nowrap pt-0.5 type-caption tabular-nums text-text-faint">{formatIncidentTime(episode.startedAt)}, {formatDuration(episode.durationSec)}</span>}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </Section>
              </div>

              {/* 같은 호스트 제안(ADR 0012). 지금의 이상보다 덜 급한 정리 일이라 맨 아래다. 합치기·다른 호스트 표시는 관리자 쓰기다. */}
              <AdminOnly><SameHostSuggestions rows={servers.rows} /></AdminOnly>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** 첫 조회 동안의 자리. 불러온 화면과 같은 모양이다: 수치 카드 줄, 주인공 줄의 두 카드, 두 목록. 깜빡이지 않는다. */
function OverviewSkeleton() {
  const rows = (count: number) => Array.from({ length: count }, (_, i) => (
    <div key={i} className="flex h-11 items-center gap-3 border-t border-border"><Skeleton className="size-2.5" /><Skeleton className="h-3.5 w-40 max-w-full" /></div>
  ));
  return (
    <div aria-hidden="true" className="flex flex-col gap-summary">
      <div className="flex flex-col gap-tile">
        <div className={CARDS}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`flex flex-col gap-intra p-4 surface-card sm:p-5 ${i === 1 ? 'lg:hidden' : ''}`}><Skeleton className="my-1 h-3 w-16" /><Skeleton className="my-1 h-7 w-14" /><Skeleton className="my-0.75 h-3 w-24 max-w-full" /></div>
          ))}
        </div>
        <div className={`${COLUMNS} gap-tile`}>
          <div className="flex h-96 flex-col gap-heading p-4 surface-card sm:p-5"><Skeleton className="h-3.5 w-40" /><Skeleton className="h-7 w-24" /><Skeleton className="w-full flex-1" /></div>
          <div className="flex h-96 flex-col gap-heading p-4 surface-card sm:p-5"><Skeleton className="h-3.5 w-28" />{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
        </div>
      </div>
      <div className={`${COLUMNS} gap-x-summary gap-y-section`}>
        {['w-24', 'w-20'].map((width) => <div key={width} className="flex flex-col gap-title"><Skeleton className={`h-5 ${width}`} /><div>{rows(3)}</div></div>)}
      </div>
    </div>
  );
}

/** 조회 실패로 판단할 수 없는 자리. 다시 시도는 페이지 위 배너가 맡는다. 색은 아이콘에만 싣는다(§5.3). */
function Unknown({ text, row = false }: { text: string; /** 목록 자리: 첫 행과 같은 위 선과 여백을 둔다. */ row?: boolean }) {
  return (
    <div className={`flex items-center gap-3 ${row ? 'border-t border-border py-3' : ''}`}>
      <RefreshCwOff className="text-attn-text" />
      <p className="type-body text-text-muted">{text}</p>
    </div>
  );
}

function SummaryCards({ rows, monitors, outageCount, activeEpisodes, logSummary, statusUnknown, noServerList, monitorsUnknown }: {
  rows: ServerRow[];
  monitors: { monitor: UptimeMonitor; row: ServerRow }[];
  outageCount: number;
  activeEpisodes: TimelineIncident[];
  logSummary: LogServiceSummary[] | null;
  /** 대상 목록 가운데 하나라도 불러오지 못했다. 정상·장애 수를 단정하지 않는다. */
  statusUnknown: boolean;
  noServerList: boolean;
  monitorsUnknown: boolean;
}) {
  // 대표 업타임은 90일이다(DESIGN.md §4.7). 보조 줄은 그 모니터의 이름과 24시간 업타임이고, 기록이 90일보다 짧으면 며칠의 값인지도 적는다.
  const lowest = monitors.reduce<(typeof monitors)[number] | undefined>((low, item) =>
    item.monitor.uptime90d !== undefined && (low?.monitor.uptime90d === undefined || item.monitor.uptime90d < low.monitor.uptime90d) ? item : low, undefined);
  const lowestMonitor = lowest?.monitor;
  const minUptime = lowestMonitor?.uptime90d;
  const longest = activeEpisodes.reduce((max, episode) => Math.max(max, episode.durationSec), 0);
  const errorTotal = logSummary?.reduce((sum, s) => sum + s.error, 0);
  const lastHour = logSummary?.reduce((sum, s) => sum + s.errorLastHour, 0) ?? 0;

  // 순서는 늘 진행 중 장애 → (정상 서버) → 최저 업타임 → 오류 로그다(칸 순서가 상태에 따라 바뀌지 않는다).
  // 카드마다 그 수의 내용으로 가고, 갈 곳이 없으면(0건, 기록 없음, 확인 불가) 누를 수 없는 카드다.
  // 조회에 실패한 칸은 0이나 "없음"이 아니라 `-`와 `확인 불가`다. 확인된 장애는 일부 목록을 불러오지 못해도 센다(§2.8).
  return (
    <section aria-label="요약" className={CARDS}>
      <StatCard label="진행 중 장애" to={outagesPath(rows, activeEpisodes)}
        value={statusUnknown && outageCount === 0 ? '-' : <span className={outageCount > 0 ? 'text-crit-text' : undefined}>{outageCount}</span>}
        unit={statusUnknown && outageCount === 0 ? undefined : '건'}
        detail={outageFoot(statusUnknown, outageCount, longest)} />
      {/* 사이드바가 보이면 그 `서버 상태`가 같은 수를 말한다. */}
      <div className="contents lg:hidden"><ServersCard rows={rows} statusUnknown={statusUnknown} noServerList={noServerList} /></div>
      <StatCard label="최저 업타임 · 90일" to={lowest && !monitorsUnknown ? monitorPath(lowest.row.server.id, lowest.monitor.id) : undefined}
        value={monitorsUnknown ? '-' : minUptime === undefined ? <NoValue reason={monitors.length === 0 ? '업타임 모니터 없음' : '아직 체크 기록 없음'} /> : uptimeFigure(minUptime)} unit={monitorsUnknown || minUptime === undefined ? undefined : '%'}
        detail={monitorsUnknown ? '확인 불가' : [lowestMonitor?.name, lowestMonitor?.uptime !== undefined ? `24시간 ${uptimeFigure(lowestMonitor.uptime)}%` : null,
          lowestMonitor?.uptimeDays !== undefined && lowestMonitor.uptimeDays < 90 ? `90일 중 ${lowestMonitor.uptimeDays}일 기록` : null].filter(Boolean).join(' · ') || undefined} />
      {/* 도착한 화면의 합이 이 수와 같다.
          시간별 막대는 없다: 수치 카드에는 그림을 넣지 않고, 정상 화면에서 유일한 빨강이 그 막대였다(§4.8, 진단 F3). */}
      <StatCard label="오류 로그 · 24시간" to={errorTotal ? ALL_LOGS_PATH : undefined}
        value={errorTotal ?? '-'} unit={errorTotal === undefined ? undefined : '건'}
        detail={errorTotal === undefined ? '확인 불가' : `최근 1시간 ${lastHour.toLocaleString()}건`} />
    </section>
  );
}

/** 정상 서버 카드. 값 `6 / 13대`, 보조 줄은 0이 아닌 상태의 수(`장애 2대, 확인 필요 3대, 대기 2대`), 모두 0이면 `모두 정상`. 일부를 모르면 정상 수는 `-`다. */
function ServersCard({ rows, statusUnknown, noServerList }: { rows: ServerRow[]; statusUnknown: boolean; noServerList: boolean }) {
  if (noServerList) return <StatCard label="정상 서버" value="-" detail="확인 불가" />;
  const count = (tone: StatusTone) => rows.filter((row) => row.state === tone).length;
  const parts = (['error', 'warn', 'idle'] as const).filter((tone) => count(tone) > 0).map((tone) => `${STATE_LABEL[tone]} ${count(tone)}대`);
  return (
    <StatCard label="정상 서버" to={SERVERS_PATH}
      // 분모는 단위와 같은 크기다(DESIGN.md §2.2 Stat 단위).
      value={<>{statusUnknown ? '-' : count('healthy')}<span className="type-stat text-text-faint"> / {rows.length}대</span></>}
      detail={[...parts, statusUnknown ? '일부 확인 불가' : parts.length === 0 ? '모두 정상' : ''].filter(Boolean).join(', ')} />
  );
}

/** 진행 중 장애 카드의 보조 줄. 0건이면 값이 말하므로 비운다. 상태를 모르면 "없음"이라 하지 않고, 확인된 장애가 있으면 그 수 옆에 `일부 확인 불가`를 붙인다. */
function outageFoot(statusUnknown: boolean, outageCount: number, longest: number): ReactNode {
  if (outageCount === 0) return statusUnknown ? '확인 불가' : undefined;
  return [longest > 0 ? `최장 ${formatDuration(longest)} 경과` : '경과 시간 확인 불가', statusUnknown ? '일부 확인 불가' : ''].filter(Boolean).join(', ') || undefined;
}

/** 두 목록의 행: 위 1px 선, 한 줄 44px, hover 채움과 선이 같은 x에서 끝나고 글자는 16px 안(row-inset), 칸은 위에 맞춘다. */
const ROW = 'row-inset grid items-start gap-x-3 border-t border-border py-3 text-text transition-colors hover:bg-surface-hover active:bg-surface-active';

/**
 * 살펴볼 서버(DESIGN.md §4.8): 상태 모양 · 이름 · 원인 · 경과. 상태 단어와 업타임 띠 열은 없다(상태는 모양과 그 접근 이름이, 업타임은 위 카드가 말한다).
 * 목록 폭이 `@2xl`보다 좁으면 원인이 이름 아래 둘째 줄로 내려가고 경과는 괄호로 붙는다(`(6분째)`). 장애가 둘 이상이면 넓어도 원인마다 붙인다:
 * 경과 열은 하나라 나머지 장애의 시간을 말할 곳이 없다.
 */
function AttentionList({ rows, timeline }: { rows: ServerRow[]; timeline: TimelineIncident[] }) {
  return (
    <div className="@container">
      <ul aria-label="살펴볼 서버">
        {rows.map((row) => {
          // 원인은 이상 항목을 `, `로 잇고 사용률은 기준을 괄호에 둔다(`메모리 72.8%(기준 70%)`, §5.4). ` · `는 담당 앞에 하나만 쓴다.
          const causeOf = (withElapsed: boolean): ReactNode => row.issues.length > 0
            ? row.issues.map((issue, index) => <Fragment key={`${issue.kind}-${issue.id}`}>{index > 0 && ', '}<ContainerName wrap name={issue.kind === 'container' ? issue.name : undefined} text={`${issue.name === row.server.name ? '' : `${issue.name} `}${withThreshold(issue.detail, issue.threshold)}${withElapsed && issue.elapsed ? `(${issue.elapsed}째)` : ''}`} /></Fragment>)
            : row.cause?.text ?? '';
          const episodes = timeline.filter((episode) => episode.targetPath.startsWith(serverPrefix(row.server.id)));
          const longest = episodes.reduce((max, episode) => Math.max(max, episode.durationSec), 0);
          const several = row.issues.filter((issue) => issue.elapsed).length > 1;
          // 진행 중 업타임 장애를 누가 맡았는지 흐린 글자로만 보인다. 맡지 않은 장애는 `담당자 없음`이다(DESIGN.md §4.13).
          const outages = episodes.filter((episode) => episode.id !== undefined);
          const owner = outages.length > 0 ? ackNote(outages.every((episode) => episode.ack) ? outages[0].ack : undefined) : '';
          const ack = owner && <span className="text-text-faint"> · {owner}</span>;
          return (
            <li key={row.server.id}>
              <Link to={serverPath(row.server.id)} className={`${ROW} grid-cols-[auto_minmax(0,1fr)] @2xl:grid-cols-[auto_minmax(0,9rem)_minmax(0,1fr)_auto] @2xl:gap-x-4`}>
                <span className="flex h-5 min-w-5 items-center justify-center"><StatusShape tone={row.state} label={STATE_LABEL[row.state]} /></span>
                <span className="min-w-0">
                  {/* 이름과 원인은 자르지 않고 줄을 바꾼다(행 전체가 링크라 잘린 글자를 따로 열 자리가 없다). */}
                  <span className="block wrap-anywhere type-label">{row.server.name}</span>
                  <span className="mt-intra block wrap-anywhere type-caption-stack text-text-muted @2xl:hidden">{causeOf(true)}{ack}</span>
                </span>
                <span className="hidden wrap-anywhere type-body text-text-muted @2xl:block">{causeOf(several)}{ack}</span>
                <span className="hidden text-right tabular-nums type-body text-text-faint @2xl:block">
                  {longest > 0 && !several && <><span className="sr-only">경과 </span>{formatDuration(longest)}</>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
