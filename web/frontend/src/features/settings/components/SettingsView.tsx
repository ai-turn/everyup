import { useId, useState } from 'react';
import type { Theme } from '../../../contexts/themes';
import type { AppSettings } from '../../../services/api';
import { ThemePicker } from './ThemePicker';
import { Button, Input, List, LoadErrorBanner, PageHeader, SegmentedControl } from '../../../components/common';
import { useAuth } from '../../../contexts/AuthContext';
import { SectionCard } from './SectionCard';
import { ControlSkeleton, SettingRow, SettingsUnavailable } from './SettingRow';
import { AccountSection } from './AccountSection';
import { AlertsSection } from './AlertsSection';
import { AuditLogRow } from './AuditLogSection';
import { MaintenanceRow } from './MaintenanceSection';
import { UsersRow, ViewerNotice } from '../../users/UsersSection';
import { ApiTokensRow } from '../../api-tokens/ApiTokensSection';
import { UserDialog } from '../../users/UserDialogs';
import { Field } from '../../alerts/components/FormLayout';
import { retentionLabel, intervalLabel } from '../retentionLabel';
import { AUDIT_RETENTION_DAYS } from '../../audit/auditDisplay';
import { env } from '../../../config/env';

const METRICS_RETENTION_OPTIONS = ['7d', '30d', '90d', '1y'];
const LOGS_RETENTION_OPTIONS = ['1d', '3d', '7d', '30d'];
const COLLECT_INTERVAL_OPTIONS = [15, 30, 60, 300];
// 수집·보존의 세그먼트는 같은 폭(256px)에 칸을 고르게 나눠 왼쪽 끝도 한 선이다. 글자 폭대로면 네 줄의 왼쪽 끝이 784~809px로 계단이었다(2026-12-18).
const SEGMENT_ROW = 'w-64 max-w-full';
/** 계정 초기화 확인 창에 직접 입력해야 하는 낱말. 모든 계정을 지우는 일이라 버튼 한 번으로 끝나지 않게 한다. */
const RESET_WORD = '초기화';

interface SettingsViewProps {
  theme: Theme;
  /** null = 서버 값을 받지 못했다(불러오는 중이거나 실패). 이때는 조작부를 그리지 않는다. */
  settings: AppSettings | null;
  backendLoading: boolean;
  settingsError: string | null;
  showResetConfirm: boolean;
  resetting: boolean;
  onThemeChange: (theme: Theme) => void;
  onMetricsRetentionChange: (value: string) => void;
  onLogsRetentionChange: (value: string) => void;
  onAuditDaysChange: (days: number) => void;
  onCollectIntervalChange: (seconds: number) => void;
  onConsecutiveFailuresChange: (n: number) => void;
  onAckNotifyChange: (on: boolean) => void;
  onResetClick: () => void;
  onResetConfirm: () => void;
  onResetCancel: () => void;
  onRetryLoad: () => void;
}

/** 수집 주기와 보존 기간. 값을 못 받았으면 조작 대신 SettingsUnavailable, 처음 불러오는 중이면 라벨과 조작 자리. */
function DataSection({ settings, loading: loadingRows, onCollectIntervalChange, onMetricsRetentionChange, onLogsRetentionChange, onAuditDaysChange }: Pick<SettingsViewProps,
  'settings' | 'onCollectIntervalChange' | 'onMetricsRetentionChange' | 'onLogsRetentionChange' | 'onAuditDaysChange'> & { loading: boolean }) {
  const collectInterval = settings?.system.collectInterval;
  const collectOptions = collectInterval === undefined || COLLECT_INTERVAL_OPTIONS.includes(collectInterval)
    ? COLLECT_INTERVAL_OPTIONS
    : [...COLLECT_INTERVAL_OPTIONS, collectInterval].sort((a, b) => a - b);
  const control = (node: React.ReactNode) => settings ? node : <ControlSkeleton />;
  return (
    <SectionCard title="수집과 보존">
      {!settings && !loadingRows ? (
        <SettingsUnavailable />
      ) : (
        <>
          <SettingRow label="수집 주기" description="EveryUp을 다시 시작하면 적용됩니다">
            <div className={SEGMENT_ROW}>{control(settings && <SegmentedControl size="md" fill
              options={collectOptions.map((sec) => ({ value: String(sec), label: intervalLabel(sec) }))}
              value={String(settings.system.collectInterval)} onChange={(v) => onCollectIntervalChange(Number(v))} />)}</div>
          </SettingRow>
          <SettingRow label="메트릭 보존 기간">
            <div className={SEGMENT_ROW}>{control(settings && <SegmentedControl size="md" fill
              options={METRICS_RETENTION_OPTIONS.map((opt) => ({ value: opt, label: retentionLabel(opt) }))}
              value={settings.retention.metrics} onChange={onMetricsRetentionChange} />)}</div>
          </SettingRow>
          <SettingRow label="로그 보존 기간">
            <div className={SEGMENT_ROW}>{control(settings && <SegmentedControl size="md" fill
              options={LOGS_RETENTION_OPTIONS.map((opt) => ({ value: opt, label: retentionLabel(opt) }))}
              value={settings.retention.logs} onChange={onLogsRetentionChange} />)}</div>
          </SettingRow>
          {/* 줄인 것 자체도 감사 로그에 남는다(서버가 기록). */}
          <SettingRow label="감사 로그 보존 기간">
            <div className={SEGMENT_ROW}>{control(settings && <SegmentedControl size="md" fill
              options={AUDIT_RETENTION_DAYS.map((days) => ({ value: String(days), label: retentionLabel(days) }))}
              value={String(settings.retention.auditDays)} onChange={(v) => onAuditDaysChange(Number(v))} />)}</div>
          </SettingRow>
          {/* 정리는 매일 자정에 돈다(checker/scheduler.go). 줄일 때는 저장 전에 한 번 묻는다(SettingsPage). */}
          <p className="type-body text-text-muted">보존 기간을 줄이면 그보다 오래된 데이터는 자정에 삭제됩니다</p>
        </>
      )}
    </SectionCard>
  );
}

/**
 * 환경 설정 홈. 휴대폰과 데스크톱이 같은 뷰다: SettingRow가 좁으면 라벨 아래로 조작을 내린다.
 * 2026-12-05 전에는 휴대폰 뷰를 따로 그려 설명 캡션·오류 문구·간격이 폭마다 달랐다.
 * 기둥은 560px(max-w-140)이다: 설정 이름과 조작이 한눈에 짝으로 읽히는 폭이다. 720px일 때는 이름과 스위치 사이가 600px 넘게 벌어졌다.
 * 공용 List는 행 패딩만큼 양옆으로 12px씩 펼쳐(list-bleed) 584px이 되므로, 링크 줄의 꺾쇠와 세그먼트의 오른쪽 끝이 한 정렬선에 선다.
 */
export function SettingsView({
  theme,
  settings,
  backendLoading,
  settingsError,
  showResetConfirm,
  resetting,
  onThemeChange,
  onMetricsRetentionChange,
  onLogsRetentionChange,
  onAuditDaysChange,
  onCollectIntervalChange,
  onConsecutiveFailuresChange,
  onAckNotifyChange,
  onResetClick,
  onResetConfirm,
  onResetCancel,
  onRetryLoad,
}: SettingsViewProps) {
  const { user, isAdmin } = useAuth();
  // 처음 불러오는 동안은 줄의 라벨을 그리고 조작 자리만 비운다. 다시 시도하는 동안에는 받아 둔 값이 있으면 조작을 그대로 둔다.
  const loadingRows = backendLoading && !settings;

  return (
    <div className="page-stack">
      <PageHeader menu title="환경 설정" />

      <div className="min-w-0 w-full max-w-140 section-stack">
        {settingsError && <LoadErrorBanner title="일부 설정을 불러오지 못했습니다" message={settingsError} onRetry={onRetryLoad} retrying={backendLoading} />}
        {user && (
          <div id="sec-account" className="scroll-mt-4">
            <AccountSection />
          </div>
        )}

        {/* 하위 화면으로 가는 줄은 한 목록이다. 줄마다 제목·설명을 단 섹션을 따로 두었을 때는 같은 이름을 세 번 읽었다. */}
        {!isAdmin && <ViewerNotice />}
        <section id="sec-manage" className="scroll-mt-4">
          <SectionCard title="관리">
            <List label="관리">
              {isAdmin && <UsersRow />}
              {isAdmin && <ApiTokensRow />}
              {isAdmin && <AuditLogRow />}
              <MaintenanceRow />
            </List>
          </SectionCard>
        </section>

        {/* 읽기 전용 계정은 설정을 보기만 한다(서버도 막는다). fieldset이 안의 컨트롤을 한 번에 끈다. */}
        <section id="sec-data" className="scroll-mt-4">
          <fieldset disabled={!isAdmin} aria-busy={loadingRows} className="min-w-0 [&:disabled_button]:cursor-not-allowed">
            <DataSection settings={settings} loading={loadingRows} onCollectIntervalChange={onCollectIntervalChange}
              onMetricsRetentionChange={onMetricsRetentionChange} onLogsRetentionChange={onLogsRetentionChange} onAuditDaysChange={onAuditDaysChange} />
            {loadingRows && <span className="sr-only">불러오는 중…</span>}
          </fieldset>
        </section>

        {/* Alert threshold — 선택 즉시 저장 */}
        <section id="sec-alert" className="scroll-mt-4">
          <fieldset disabled={!isAdmin} aria-busy={loadingRows} className="min-w-0 [&:disabled_button]:cursor-not-allowed">
            <AlertsSection alerts={settings?.alerts ?? null} loading={loadingRows} onChange={onConsecutiveFailuresChange}
              onAckNotifyChange={onAckNotifyChange} />
          </fieldset>
        </section>

        {/* 개인 취향 설정이라 조직 설정(수집·장애 판정) 뒤에 둔다. 페이지에서 가장 큰 블록이 첫 화면을 차지했다. */}
        <section id="sec-ui" className="scroll-mt-4">
          <SectionCard title="테마">
            <ThemePicker value={theme} onChange={onThemeChange} />
          </SectionCard>
        </section>

        {/* 계정 초기화: 중립 섹션 + 붉은 글자 버튼(DESIGN.md §9 위험 구역 스타일 금지) */}
        {isAdmin && <section id="sec-danger" className="scroll-mt-4">
          <SectionCard title="계정 초기화">
            <div className="flex flex-col gap-label sm:flex-row sm:items-center sm:justify-between sm:gap-group">
              <p className="type-body text-text-muted">
                {env.useMock ? '모든 계정과 API 토큰을 지우고 초기 설정 화면으로 돌아갑니다. 데모에서는 쓸 수 없습니다.' : '모든 계정과 API 토큰을 지우고 초기 설정 화면으로 돌아갑니다'}
              </p>
              <Button variant="destructive" className="self-start sm:self-auto" onClick={onResetClick} disabled={env.useMock}>모든 계정 삭제</Button>
            </div>
          </SectionCard>
        </section>}
      </div>

      {showResetConfirm && <ResetAccountDialog busy={resetting} onClose={onResetCancel} onConfirm={onResetConfirm} />}
    </div>
  );
}

/** 계정 초기화 확인. 되돌릴 수 없고 모든 계정을 지우므로 `초기화`를 직접 입력해야 버튼이 켜진다. */
function ResetAccountDialog({ busy, onClose, onConfirm }: { busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const id = useId();
  const [typed, setTyped] = useState('');
  const confirmed = typed.trim() === RESET_WORD;
  return (
    <UserDialog title="모든 계정을 삭제할까요?" onClose={onClose} busy={busy} onSubmit={() => { if (confirmed) onConfirm(); }}
      footer={<>
        <Button type="button" variant="secondary" onClick={onClose}>취소</Button>
        <Button type="submit" variant="danger" disabled={!confirmed} loading={busy}>모든 계정 삭제</Button>
      </>}>
      <p className="type-body text-text-muted">내 계정을 포함한 모든 계정과 API 토큰을 삭제하고, 접속한 사람은 모두 로그아웃됩니다. 모니터와 수집한 데이터는 남습니다. 되돌릴 수 없습니다.</p>
      <Field label={`확인하려면 "${RESET_WORD}"를 입력하세요`} htmlFor={`${id}-word`}>
        <Input id={`${id}-word`} autoComplete="off" spellCheck={false} value={typed} placeholder={RESET_WORD} onChange={(event) => setTyped(event.target.value)} />
      </Field>
    </UserDialog>
  );
}
