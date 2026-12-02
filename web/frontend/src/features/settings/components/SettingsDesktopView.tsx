import type { Theme } from '../../../contexts/themes';
import { ThemePicker } from './ThemePicker';
import { Button, ConfirmDialog, PageHeader, SegmentedControl } from '../../../components/common';
import { useAuth } from '../../../contexts/AuthContext';
import { SectionCard } from './SectionCard';
import { SettingRow } from './SettingRow';
import { AccountSection } from './AccountSection';
import { AlertsSection } from './AlertsSection';
import { AuditLogSection } from './AuditLogSection';
import { MaintenanceSection } from './MaintenanceSection';
import { StatusPagesSection } from './StatusPagesSection';
import { UsersSection } from '../../users/UsersSection';
import { ApiTokensSection } from '../../api-tokens/ApiTokensSection';
import { retentionLabel, intervalLabel } from '../retentionLabel';
import { AUDIT_RETENTION_DAYS } from '../../audit/auditDisplay';
import { env } from '../../../config/env';
import { RefreshCwOff } from 'lucide-react';

const METRICS_RETENTION_OPTIONS = ['7d', '30d', '90d', '1y'];
const LOGS_RETENTION_OPTIONS = ['1d', '3d', '7d', '30d'];
const COLLECT_INTERVAL_OPTIONS = [15, 30, 60, 300];

interface SettingsDesktopViewProps {
  theme: Theme;
  metricsRetention: string;
  logsRetention: string;
  auditDays: number;
  collectInterval: number;
  consecutiveFailures: number;
  ackNotify: boolean;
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

export function SettingsDesktopView({
  theme,
  metricsRetention,
  logsRetention,
  auditDays,
  collectInterval,
  consecutiveFailures,
  ackNotify,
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
}: SettingsDesktopViewProps) {
  const { user, isAdmin } = useAuth();
  const collectOptions = COLLECT_INTERVAL_OPTIONS.includes(collectInterval)
    ? COLLECT_INTERVAL_OPTIONS
    : [...COLLECT_INTERVAL_OPTIONS, collectInterval].sort((a, b) => a - b);

  return (
    <div>
      <PageHeader menu title="환경 설정" />
      {settingsError && (
        <div role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 type-body text-text">
          <RefreshCwOff className="text-attn-text" />
          <span className="min-w-0 flex-1">일부 설정을 불러오지 못했습니다. {settingsError}</span>
          <Button size="sm" variant="secondary" onClick={onRetryLoad}>다시 시도</Button>
        </div>
      )}

      <div>
        <div className="min-w-0 w-full max-w-4xl section-stack">
          {user && (
            <div id="sec-account" className="scroll-mt-4">
              <AccountSection />
            </div>
          )}
          <UsersSection />
          <ApiTokensSection />
          <AuditLogSection />

          <section id="sec-ui" className="scroll-mt-4">
            <SectionCard title="화면">
              <ThemePicker value={theme} onChange={onThemeChange} />
            </SectionCard>
          </section>

          {/* 읽기 전용 계정은 설정을 보기만 한다(서버도 막는다). fieldset이 안의 컨트롤을 한 번에 끈다. */}
          <section id="sec-data" className="scroll-mt-4">
            <fieldset disabled={!isAdmin} className="min-w-0 [&:disabled_button]:cursor-not-allowed">
            <SectionCard title="데이터 수집 및 보존">
              {backendLoading ? (
                <div className="space-y-label">
                  <div className="h-10 bg-surface-hover rounded-lg animate-pulse" />
                  <div className="h-10 bg-surface-hover rounded-lg animate-pulse" />
                </div>
              ) : (
                <>
                  <SettingRow label="수집 주기" description="EveryUp을 다시 시작하면 적용됩니다">
                    <SegmentedControl
                      size="md"
                      ariaLabel="수집 주기"
                      options={collectOptions.map((sec) => ({ value: String(sec), label: intervalLabel(sec) }))}
                      value={String(collectInterval)}
                      onChange={(v) => onCollectIntervalChange(Number(v))}
                    />
                  </SettingRow>

                  <SettingRow label="메트릭 보존 기간">
                    <SegmentedControl
                      size="md"
                      ariaLabel="메트릭 보존 기간"
                      options={METRICS_RETENTION_OPTIONS.map((opt) => ({ value: opt, label: retentionLabel(opt) }))}
                      value={metricsRetention}
                      onChange={onMetricsRetentionChange}
                    />
                  </SettingRow>

                  <SettingRow label="로그 보존 기간">
                    <SegmentedControl
                      size="md"
                      ariaLabel="로그 보존 기간"
                      options={LOGS_RETENTION_OPTIONS.map((opt) => ({ value: opt, label: retentionLabel(opt) }))}
                      value={logsRetention}
                      onChange={onLogsRetentionChange}
                    />
                  </SettingRow>

                  {/* 줄인 것 자체도 감사 로그에 남는다(서버가 기록). */}
                  <SettingRow label="감사 로그 보존 기간">
                    <SegmentedControl
                      size="md"
                      ariaLabel="감사 로그 보존 기간"
                      options={AUDIT_RETENTION_DAYS.map((days) => ({ value: String(days), label: `${days}일` }))}
                      value={String(auditDays)}
                      onChange={(v) => onAuditDaysChange(Number(v))}
                    />
                  </SettingRow>

                  <p className="pt-3 type-body text-text-muted">
                    보존 기간을 줄이면 기간을 초과한 기존 데이터는 다음 정리 주기에 삭제됩니다.
                  </p>
                </>
              )}
            </SectionCard>
            </fieldset>
          </section>

          {/* Alert threshold — 선택 즉시 저장 */}
          <section id="sec-alert" className="scroll-mt-4">
            <fieldset disabled={!isAdmin} className="min-w-0 [&:disabled_button]:cursor-not-allowed">
              <AlertsSection value={consecutiveFailures} loading={backendLoading} onChange={onConsecutiveFailuresChange}
          ackNotify={ackNotify} onAckNotifyChange={onAckNotifyChange} />
            </fieldset>
          </section>

          <section id="sec-maintenance" className="scroll-mt-4">
            <MaintenanceSection />
          </section>
          <StatusPagesSection />

          {/* Account Reset — ver2 프로토타입 오마주: 중립 카드 + 우측 붉은 텍스트 액션 */}
          {isAdmin && <section id="sec-danger" className="scroll-mt-4">
            <SectionCard title="계정 초기화" subtitle="관리자 계정을 삭제하고 최초 설정 상태로 초기화합니다">
              <div className="flex items-center justify-between gap-4">
                <p className="type-body text-text-muted">
                  {env.useMock ? '데모 환경에서는 계정 초기화를 사용할 수 없습니다.' : '모든 계정 정보가 삭제되며, 다시 계정을 생성해야 합니다. 이 작업은 되돌릴 수 없습니다.'}
                </p>
                <Button variant="destructive" onClick={onResetClick} disabled={env.useMock}>
                  계정 초기화
                </Button>
              </div>
            </SectionCard>
          </section>}

        </div>
      </div>

      <ConfirmDialog
        isOpen={showResetConfirm}
        onClose={onResetCancel}
        onConfirm={onResetConfirm}
        title="정말 초기화하시겠습니까?"
        message="모든 계정 정보가 삭제되며, 다시 계정을 생성해야 합니다. 이 작업은 되돌릴 수 없습니다."
        confirmLabel="초기화"
        cancelLabel="취소"
        isProcessing={resetting}
      />
    </div>
  );
}
