import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { Button, ButtonLink, ConfirmDialog, CopyButton, COPY_ACTION_SUBTLE, Input, LoadErrorBanner, OverflowMenu, PageHeader, Section, SegmentedControl, Select, Toggle } from '../../components/common';
import { Field } from '../../features/alerts/components/FormLayout';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { copyTextToClipboard } from '../../hooks/useClipboardCopy';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { api, type PublicStatusPage, type StatusPage, type StatusPageTheme } from '../../services/api';
import { env } from '../../config/env';
import { getErrorMessage } from '../../utils/errors';
import { StatusPageView } from '../../features/status-pages/StatusPageView';
import { MonitorRowsEditor } from '../../features/status-pages/MonitorRowsEditor';
import { badgeSnippets } from '../../features/status-pages/editorRows';
import { useStatusPageEditor, type Change, type SaveState, type Settings } from '../../features/status-pages/useStatusPageEditor';

const THEMES: { value: StatusPageTheme; label: string }[] = [
  { value: 'visitor', label: '방문자 기기 설정' },
  { value: 'light', label: '라이트' },
  { value: 'dark', label: '다크' },
];
const ZONES = ['Asia/Seoul', 'Asia/Tokyo', 'Asia/Singapore', 'UTC', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles'];

const resolvedTheme = (theme: StatusPageTheme) =>
  theme === 'visitor' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme;

function Check({ checked, onChange, title, description }: { checked: boolean; onChange: (v: boolean) => void; title: string; description?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="icon-lead size-4 shrink-0 cursor-pointer accent-accent" />
      <span className="min-w-0">
        <span className="block type-label text-text">{title}</span>
        {description && <span className="mt-intra block type-caption-stack text-text-muted">{description}</span>}
      </span>
    </label>
  );
}

function Block({ title, meta, actions, children }: { title: string; meta?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <Section title={title} meta={meta} actions={actions}><div className="space-y-heading">{children}</div></Section>;
}

function SaveStatus({ save, blocked }: { save: SaveState; blocked?: string }) {
  const text = blocked ? '저장 안 됨'
    : save.kind === 'saving' ? '저장 중…'
    : save.kind === 'saved' && save.at ? `저장됨 ${save.at.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`
    : '';
  return <span role="status" className={`type-caption ${blocked ? 'text-crit-text' : 'text-text-faint'}`}>{text}</span>;
}

const copy = async (text: string) => {
  try { await copyTextToClipboard(text); toast.success('복사되었습니다'); return true; } catch { toast.error('복사에 실패했습니다.'); return false; }
};

/** 공개 모니터마다 상태·24시간 업타임 배지를 붙이는 조각(목업 §4). 저장된 줄의 배지 주소를 쓴다. */
function BadgesBlock({ page, origin }: { page: StatusPage; origin: string }) {
  const badges = page.entries.filter((e) => e.serviceId && e.badgeSlug);
  return (
    <Block title="배지" meta="공개 모니터마다">
      <p className="type-body text-text-muted">README나 위키에 붙이는 SVG입니다. 페이지가 공개일 때만 응답합니다.</p>
      {badges.length === 0 ? <p className="type-body text-text-muted">공개한 모니터가 없습니다.</p> : (
        <ul className="divide-y divide-border border-y border-border">
          {badges.map((entry) => {
            const s = badgeSnippets(origin, page.slug, entry.badgeSlug!, entry.name);
            return (
              <li key={entry.serviceId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                <span className="min-w-0 flex-1 truncate type-label text-text">{entry.name}</span>
                {page.published && !env.useMock && (
                  <span className="flex items-center gap-1.5">
                    <img src={s.url} alt={`${entry.name} 상태 배지`} height={20} />
                    <img src={s.url.replace(/status\.svg$/, 'uptime.svg')} alt={`${entry.name} 업타임 배지`} height={20} />
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <CopyButton title={`${entry.name} 배지 Markdown 복사`} className={COPY_ACTION_SUBTLE} onCopy={() => copy(s.markdown)}>Markdown</CopyButton>
                  <CopyButton title={`${entry.name} 배지 HTML 복사`} className={COPY_ACTION_SUBTLE} onCopy={() => copy(s.html)}>HTML</CopyButton>
                  <CopyButton title={`${entry.name} 배지 URL 복사`} className={COPY_ACTION_SUBTLE} onCopy={() => copy(s.url)}>URL</CopyButton>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="type-caption text-text-muted">라벨은 기본이 한국어입니다. 주소 끝에 <span className="font-mono">?lang=en</span>을 붙이면 영어, <span className="font-mono">?label=이름</span>이면 왼쪽 글자를 바꿉니다.</p>
    </Block>
  );
}

/** 오른쪽 고정 미리보기. 테마는 페이지 설정대로, 폭은 데스크톱·모바일을 고른다(좁은 폭 모양은 컨테이너 기준). */
function PreviewPane({ page, theme }: { page: PublicStatusPage | null; theme: StatusPageTheme }) {
  const [width, setWidth] = useState<'desktop' | 'mobile'>('desktop');
  return (
    <div className="min-w-0 xl:sticky xl:top-4">
      <div className="mb-label flex flex-wrap items-center gap-2 type-caption text-text-muted">
        <span>미리보기</span><span className="text-text-faint">·</span><span>저장하면 바로 반영</span>
        <span className="ml-auto">
          <SegmentedControl size="sm" ariaLabel="미리보기 폭" options={[{ value: 'desktop', label: '데스크톱' }, { value: 'mobile', label: '모바일' }]} value={width} onChange={setWidth} />
        </span>
      </div>
      <div data-theme={resolvedTheme(theme)} className={`mx-auto overflow-hidden rounded-lg border border-border bg-bg text-text ${width === 'mobile' ? 'max-w-97.5' : ''}`} role="img" aria-label="공개 페이지 미리보기">
        {/* 미리보기는 보여 주기만 한다: 포커스와 낭독에서 빼서(inert) 페이지 제목(h1)이 둘이 되지 않게 한다. */}
        <div inert>
        {page ? <StatusPageView page={page} now={new Date(page.generatedAt)} preview /> : <div className="h-64 animate-pulse bg-surface-hover" />}
        </div>
      </div>
    </div>
  );
}

function BasicsBlock({ settings, change, slugError, logo, onPickLogo, onClearLogo }: {
  settings: Settings; change: Change; slugError?: string; logo?: string; onPickLogo: (file: File | undefined) => void; onClearLogo: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <Block title="기본">
      <Field label="페이지 이름" htmlFor="sp-name" hint="방문자에게 보이는 제품·서비스 이름입니다." error={settings.name.trim() ? undefined : '페이지 이름을 적어 주세요.'}>
        <Input id="sp-name" value={settings.name} maxLength={80} onChange={(e) => change('name', e.target.value)} />
      </Field>
      <Field label="주소" htmlFor="sp-slug" hint="영문 소문자·숫자·하이픈. 바꾸면 이전 주소는 열리지 않습니다." error={slugError}>
        <div className="flex">
          <span className="flex shrink-0 items-center whitespace-nowrap rounded-l-lg border border-r-0 border-border-strong bg-surface-hover px-2.5 font-mono text-xs text-text-muted">/status/</span>
          <Input id="sp-slug" mono value={settings.slug} maxLength={40} className="rounded-l-none" invalid={Boolean(slugError)} onChange={(e) => change('slug', e.target.value.toLowerCase())} />
        </div>
      </Field>
      <Field label="로고" hint="PNG·SVG·JPEG·WebP, 256KB 이하, 정사각형 권장. 없으면 이름 첫 글자를 씁니다.">
        <div className="flex flex-wrap items-center gap-3">
          {logo
            ? <img src={logo} alt="" className="size-10 rounded-md object-contain" />
            : <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-md bg-accent type-card-title text-accent-text">{[...settings.name][0] ?? ''}</span>}
          <Button variant="secondary" onClick={() => fileInput.current?.click()}>이미지 올리기</Button>
          {logo && <Button variant="ghost" onClick={onClearLogo}>지우기</Button>}
          <input ref={fileInput} type="file" accept="image/png,image/svg+xml,image/jpeg,image/webp" className="hidden" onChange={(e) => { onPickLogo(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </Field>
      <Field label="테마">
        <SegmentedControl ariaLabel="테마" options={THEMES} value={settings.theme} onChange={(v) => change('theme', v)} />
      </Field>
    </Block>
  );
}

function DisplayBlock({ settings, change }: { settings: Settings; change: Change }) {
  return (
    <Block title="표시">
      <Check checked={settings.showUptime} onChange={(v) => change('showUptime', v)} title="업타임 % 표시" />
      <Check checked={settings.showIncidents} onChange={(v) => change('showIncidents', v)} title="최근 장애 이력 (30일)" />
      <Check checked={settings.showMaintenance} onChange={(v) => change('showMaintenance', v)} title="예정된 점검" description="상태 페이지에 표시하기로 한 점검 가운데 공개 모니터에 걸린 것을 30일 앞까지 보입니다." />
      <Check checked={settings.showResponseTime} onChange={(v) => change('showResponseTime', v)} title="응답 시간 그래프" description="모니터마다 24시간 응답 시간을 띠 아래에 그립니다." />
      <div className="max-w-65">
        <Field label="시간대" htmlFor="sp-tz">
          <Select id="sp-tz" value={settings.timezone} onChange={(e) => change('timezone', e.target.value)}>
            {[...new Set([settings.timezone, ...ZONES])].map((zone) => <option key={zone} value={zone}>{zone}</option>)}
          </Select>
        </Field>
      </div>
    </Block>
  );
}

/** 환경 설정 › 상태 페이지 › 이름(목업 §3.2): 왼쪽 폼, 오른쪽 고정 미리보기. 바꾸는 즉시 저장한다(환경 설정과 같다). */
export function StatusPageEditorPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const { unsaved, page, settings, rows, monitors, logo, preview, loadError, save, blocked, change, changeRows, pickLogo, clearLogo, reload } = useStatusPageEditor(id);
  // 바꾸는 즉시 저장하지만, 디바운스 중이거나 저장이 막혀 있으면 떠날 때 묻는다.
  const leave = useLeaveGuard(unsaved);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useBreadcrumb([{ label: '상태 페이지', to: '/settings/status-pages' }, { label: settings?.name || '…' }]);

  const remove = async () => {
    try {
      await api.deleteStatusPage(id);
      toast.success('상태 페이지를 삭제했습니다');
      leave.release();
      navigate('/settings/status-pages');
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  const shownPreview = useMemo(() => preview && settings ? { ...preview, ...settings, logoUrl: logo.preview } : null, [preview, settings, logo.preview]);

  if (loadError) return <LoadErrorBanner title="상태 페이지를 불러오지 못했습니다" message={loadError} onRetry={reload} />;
  if (!page || !settings) return <div className="h-40 animate-pulse rounded-lg bg-surface-hover" />;

  const origin = window.location.origin + import.meta.env.BASE_URL.replace(/\/$/, '');
  const publicPath = `/status/${page.slug}`;
  const checked = rows.filter((r) => r.kind === 'monitor' && r.checked).length;
  const monitorTotal = rows.filter((r) => r.kind === 'monitor').length;
  const slugError = blocked?.includes('주소') ? blocked : undefined;
  // 주소와 페이지 이름은 칸 아래에 말하고, 나머지는 머리말 아래 한 줄로 말한다.
  const blockedNote = blocked && !slugError && settings.name.trim() ? blocked : undefined;

  return (
    <div>
      {leave.dialog}
      <PageHeader
        title={settings.name || '상태 페이지'}
        truncateTitle
        meta={(
          <p className="type-body text-text-muted">
            <span className="font-mono text-xs">{origin}{publicPath}</span>
            <span className="text-text-faint"> · </span>{page.published ? '공개' : '비공개'}
            <span className="text-text-faint"> · </span>모니터 {checked}개
          </p>
        )}
        actions={(
          <>
            <SaveStatus save={save} blocked={blocked} />
            <span className="flex items-center gap-2">
              <Toggle checked={settings.published} onChange={(v) => change('published', v)} ariaLabel="공개" />
              <span className="type-label text-text">공개</span>
            </span>
            <ButtonLink variant="secondary" to={publicPath} target="_blank" rel="noreferrer" reloadDocument aria-disabled={!page.published} title={page.published ? undefined : '공개하면 열 수 있습니다'} onClick={(e) => { if (!page.published) e.preventDefault(); }}>
              <ExternalLink />열기
            </ButtonLink>
            <OverflowMenu items={[{ label: '상태 페이지 삭제', icon: Trash2, danger: true, onSelect: () => setConfirmDelete(true) }]} />
          </>
        )}
      />

      {blockedNote && <p role="alert" className="mb-6 type-body text-crit-text">{blockedNote}</p>}

      <div className="grid items-start gap-section xl:grid-cols-[minmax(0,27.5rem)_minmax(0,1fr)]">
        <div className="section-stack min-w-0">
          <BasicsBlock settings={settings} change={change} slugError={slugError} logo={logo.preview} onPickLogo={pickLogo} onClearLogo={clearLogo} />

          <Block
            title="공개 모니터"
            meta={`${checked}/${monitorTotal}`}
            actions={<Button size="sm" variant="secondary" onClick={() => changeRows([{ key: `s${Date.now()}`, kind: 'section', name: '' }, ...rows])}><Plus />구역 제목</Button>}
          >
            {monitorTotal === 0
              ? <p className="type-body text-text-muted">업타임 모니터가 없습니다. 서버 화면에서 모니터를 먼저 추가하세요.</p>
              : <MonitorRowsEditor rows={rows} monitors={monitors} onChange={changeRows} />}
            <p className="type-body text-text-muted">왼쪽은 EveryUp 안의 이름과 주소(방문자에게 보이지 않음), 오른쪽은 페이지에 보일 이름입니다. 끌거나 손잡이에서 방향키로 순서를 바꿉니다. 구역 제목은 선택입니다.</p>
          </Block>

          <DisplayBlock settings={settings} change={change} />

          <BadgesBlock page={page} origin={origin} />
        </div>

        <PreviewPane page={shownPreview} theme={settings.theme} />
      </div>

      <ConfirmDialog
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        title="상태 페이지 삭제"
        message={`${settings.name} 페이지를 삭제할까요?`}
        description="공개 주소와 배지가 바로 멈춥니다. 모니터와 기록은 지워지지 않습니다."
        confirmLabel="삭제"
        variant="danger"
      />
    </div>
  );
}
