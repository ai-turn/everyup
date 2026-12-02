import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
// 공개 페이지는 앱과 다른 작은 번들이다. 공용 컴포넌트는 배럴(index.ts) 대신 파일을 직접 읽어 Tooltip·floating-ui를 끌어오지 않는다.
import { StatusShape } from '../../components/common/StatusShape';
import type { PublicIncident, PublicMaintenance, PublicMonitor, PublicStatusItem, PublicStatusPage } from '../../services/api/statusPages';
import {
  BAR_DAYS, BAR_DAYS_NARROW, dateIn, daySlots, dayTone, formatClock, formatDay, formatDuration, formatPercent, formatWindow,
  monitorStatus, monitorsOf, pageSummary, splitIncidents,
} from './publicStatus';

const CELL: Record<ReturnType<typeof dayTone>, string> = {
  none: 'bg-surface-hover',
  ok: 'bg-ok',
  partial: 'bg-attn',
  down: 'bg-crit',
  maintenance: 'bg-maintenance',
};

const BAND: Record<'ok' | 'incident' | 'idle', string> = {
  ok: 'border-border bg-surface',
  incident: 'border-crit-border bg-crit-bg',
  idle: 'border-transparent bg-surface-hover',
};

/** 90일 띠. 좁은 폭(컨테이너 36rem 미만)에서는 앞의 45칸을 숨겨 최근 45일만 남긴다. */
function UptimeBar({ monitor, today }: { monitor: PublicMonitor; today: string }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const slots = daySlots(monitor.days, today);
  const hoveredSlot = hovered === null ? null : slots[hovered];
  const tones = slots.map(dayTone);
  const partial = tones.filter((t) => t === 'partial').length;
  const down = tones.filter((t) => t === 'down').length;
  const maintenance = tones.filter((t) => t === 'maintenance').length;
  const label = `최근 90일 일별 업타임, ${partial + down === 0 ? '장애 없음' : `일부 실패 ${partial}일, 전체 실패 ${down}일`}${maintenance ? `, 점검 ${maintenance}일` : ''}`;
  return (
    <div className="space-y-intra">
      <div role="img" aria-label={label} className="flex h-5 gap-0.5 @max-xl:h-4 @max-xl:gap-px">
        {slots.map((slot, index) => (
          <span
            key={slot.date}
            onMouseEnter={() => setHovered(index)}
            onMouseLeave={() => setHovered(null)}
            className={`min-w-0 flex-1 rounded-xs ${CELL[tones[index]]} ${index < BAR_DAYS - BAR_DAYS_NARROW ? '@max-xl:hidden' : ''}`}
          />
        ))}
      </div>
      <div className="flex justify-between gap-3 type-caption text-text-faint">
        <span className="@max-xl:hidden">{BAR_DAYS}일 전</span>
        <span className="hidden @max-xl:inline">{BAR_DAYS_NARROW}일 전</span>
        {/* 칸에 마우스를 올리면 그날의 값을 가운데에 보인다(앱의 90일 띠와 같다). */}
        {hoveredSlot && <span className="tabular-nums text-text">{hoveredSlot.date} {hoveredSlot.uptime === null ? (hoveredSlot.maintenance ? '점검' : '기록 없음') : `${hoveredSlot.uptime.toFixed(2)}%${hoveredSlot.maintenance ? ', 점검' : ''}`}</span>}
        <span>오늘</span>
      </div>
    </div>
  );
}

/** 24시간 응답 시간(선택 항목, 기본 꺼짐). 축 없는 작은 선 하나와 평균. */
function ResponseTimeLine({ points }: { points: NonNullable<PublicMonitor['responseTimes']> }) {
  if (points.length < 2) return null;
  const max = Math.max(...points.map((p) => p.ms));
  const avg = Math.round(points.reduce((sum, p) => sum + p.ms, 0) / points.length);
  const line = points.map((p, i) => `${(i / (points.length - 1)) * 100},${24 - (p.ms / max) * 22}`).join(' ');
  return (
    <div className="space-y-intra">
      <svg viewBox="0 0 100 24" preserveAspectRatio="none" className="h-6 w-full" role="img" aria-label={`24시간 평균 응답 시간 ${avg}ms`}>
        <polyline points={line} fill="none" stroke="var(--chart-1)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <p className="type-caption text-text-faint">응답 시간 24시간 · 평균 <span className="tabular-nums">{avg}ms</span></p>
    </div>
  );
}

function MonitorRow({ monitor, today, showUptime, showResponseTime }: { monitor: PublicMonitor; today: string; showUptime: boolean; showResponseTime: boolean }) {
  const { tone, word } = monitorStatus(monitor.status);
  return (
    <li className="flex flex-col gap-label border-t border-border py-3.5 last:border-b">
      <div className="flex items-center gap-label">
        <span className="flex min-w-0 flex-1 items-center gap-label type-label text-text">
          <StatusShape tone={tone} />
          <span className="min-w-0 wrap-anywhere">{monitor.name}</span>
        </span>
        <span className={tone === 'error' ? 'text-crit-text' : tone === 'idle' ? 'text-text-faint' : 'text-text-muted'}>{word}</span>
        {showUptime && (
          <span className="min-w-15 text-right tabular-nums text-text">{monitor.uptime === null ? '-' : formatPercent(monitor.uptime)}</span>
        )}
      </div>
      <UptimeBar monitor={monitor} today={today} />
      {showResponseTime && monitor.responseTimes && <ResponseTimeLine points={monitor.responseTimes} />}
    </li>
  );
}

function IncidentRow({ incident, timeZone, now, open = false }: { incident: PublicIncident; timeZone: string; now: Date; open?: boolean }) {
  const end = incident.endedAt ? new Date(incident.endedAt) : now;
  const duration = formatDuration(end.getTime() - new Date(incident.startedAt).getTime());
  return (
    <details open={open} className="group border-t border-border py-3 last:border-b">
      <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-16 tabular-nums text-text-faint">{formatDay(incident.startedAt, timeZone, now)}</span>
        <span className={`min-w-0 flex-1 wrap-anywhere type-label ${incident.endedAt ? 'text-text' : 'text-crit-text'}`}>{incident.monitor} 응답 없음</span>
        <span className="tabular-nums text-text-muted">{incident.endedAt ? duration : `${duration}째`}</span>
        <ChevronDown size={14} aria-hidden="true" className="text-text-faint transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <ul className="mt-3 pl-19 text-text-muted @max-xl:pl-0">
        <li className="flex gap-3 py-0.5"><span className="min-w-10 tabular-nums text-text-faint">{formatClock(incident.startedAt, timeZone)}</span><span>응답 없음이 확인되었습니다.</span></li>
        {incident.endedAt && <li className="flex gap-3 py-0.5"><span className="min-w-10 tabular-nums text-text-faint">{formatClock(incident.endedAt, timeZone)}</span><span>복구되었습니다.</span></li>}
      </ul>
    </details>
  );
}

/** 줄에는 ID가 없다(공개 응답에 내부 ID를 싣지 않는다). 이름에 같은 이름의 순번을 붙여 키로 쓴다. */
function itemKeys(items: PublicStatusItem[]) {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = item.section !== undefined ? `s:${item.section}` : `m:${item.monitor?.name}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { item, key: `${base}#${n}` };
  });
}

/** 예정된 점검 한 줄(목업 A안): 왼쪽 시각, 오른쪽 이름(진행 중이면 흐린 "진행 중")과 영향받는 표시 이름. */
function MaintenanceRow({ window, timeZone, now }: { window: PublicMaintenance; timeZone: string; now: Date }) {
  return (
    <li className="flex gap-lead border-t border-border py-3 last:border-b @max-xl:flex-col @max-xl:gap-intra">
      <span className="min-w-38 tabular-nums text-text">{formatWindow(window.startsAt, window.endsAt, timeZone, now)}</span>
      <span className="min-w-0 flex-1">
        <span className="type-label text-text">{window.name}</span>
        {window.ongoing && <span className="text-text-faint"> 진행 중</span>}
        <span className="mt-intra block wrap-anywhere text-text-muted">{window.monitors.join(', ')}</span>
      </span>
    </li>
  );
}

function PageSection({ title, meta, children }: { title: string; meta?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-lead">
      <div className="flex items-baseline gap-label">
        <h2 className="type-section-title text-text">{title}</h2>
        {meta && <span className="type-caption text-text-faint">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

/**
 * 공개 상태 페이지 A안(목업 §1): 요약 띠 하나, 그 아래 상자 없는 헤어라인 목록. 공개 페이지와 편집기 미리보기가 같이 쓴다.
 * 좁은 폭은 화면이 아니라 컨테이너 기준(@container)이라 미리보기의 모바일 폭에서도 같은 모양이 나온다.
 */
export function StatusPageView({ page, now, logoUrl, preview = false }: { page: PublicStatusPage; now: Date; logoUrl?: string; preview?: boolean }) {
  // 편집기 미리보기 안에서는 페이지 제목이 편집기의 h1과 겹치지 않게 문단으로 둔다.
  const Title = preview ? 'p' : 'h1';
  const summary = pageSummary(page, now);
  const today = dateIn(page.timezone, now);
  const { ongoing, resolved } = splitIncidents(page.incidents);
  const logo = logoUrl ?? page.logoUrl;
  const monitorCount = monitorsOf(page).length;
  const updated = new Date(page.generatedAt);
  const updatedLabel = `${updated.toLocaleDateString('ko-KR', { timeZone: page.timezone, month: 'long', day: 'numeric' })} ${formatClock(page.generatedAt, page.timezone)}`;

  return (
    <div className="@container">
      <div className="mx-auto flex max-w-190 flex-col gap-section px-6 pt-10 pb-12 type-body text-text @max-xl:px-4 @max-xl:pt-5 @max-xl:pb-8">
        <header className="flex items-center gap-label">
          {logo
            ? <img src={logo} alt="" className="size-7 shrink-0 rounded-md object-contain" />
            : <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-md bg-accent type-label text-accent-text">{[...page.name][0] ?? ''}</span>}
          <Title className="min-w-0 wrap-anywhere type-card-title">{page.name}</Title>
        </header>

        <div role="status" className={`flex items-center gap-3 rounded-lg border p-4 ${BAND[summary.band]}`}>
          <StatusShape tone={summary.tone} size={24} />
          <div className="min-w-0 flex-1">
            <p className="type-stat">{summary.title}</p>
            <p className="mt-intra wrap-anywhere text-text-muted">{summary.sub}</p>
          </div>
        </div>

        {ongoing.length > 0 && (
          <PageSection title="진행 중">
            {ongoing.map((incident) => <IncidentRow key={incident.startedAt + incident.monitor} incident={incident} timeZone={page.timezone} now={now} open />)}
          </PageSection>
        )}

        {monitorCount > 0 && (
          <PageSection title="업타임" meta="90일">
            <ul>
              {itemKeys(page.items).map(({ item, key }) => item.section !== undefined
                ? <li key={key} className="mt-item mb-2 type-label-sm text-text-muted first:mt-0">{item.section}</li>
                : item.monitor && <MonitorRow key={key} monitor={item.monitor} today={today} showUptime={page.showUptime} showResponseTime={page.showResponseTime} />)}
            </ul>
          </PageSection>
        )}

        {page.showMaintenance && page.maintenances.length > 0 && (
          <PageSection title="예정된 점검">
            <ul>{page.maintenances.map((window) => <MaintenanceRow key={window.name + window.startsAt} window={window} timeZone={page.timezone} now={now} />)}</ul>
          </PageSection>
        )}

        {page.showIncidents && (
          <PageSection title="최근 장애" meta={`30일 · ${resolved.length}건`}>
            {resolved.length === 0
              ? <p className="border-y border-border py-3 text-text-muted">최근 30일 동안 장애가 없습니다.</p>
              : resolved.map((incident) => <IncidentRow key={incident.startedAt + incident.monitor} incident={incident} timeZone={page.timezone} now={now} />)}
          </PageSection>
        )}

        <footer className="flex flex-col gap-intra pt-heading text-center type-caption text-text-faint">
          <a href="https://github.com/ai-turn/everyup" className="hover:underline">Powered by <b className="font-medium text-text-muted">EveryUp</b></a>
          <p>갱신 {updatedLabel} · {page.timezone}</p>
        </footer>
      </div>
    </div>
  );
}
