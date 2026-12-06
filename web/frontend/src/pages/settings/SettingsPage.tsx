import { useCallback, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../utils/errors';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { api, type AppSettings } from '../../services/api';
import { env } from '../../config/env';
import { SettingsView } from '../../features/settings/components/SettingsView';
import { planSettingSave, readSetting, type SettingKey, type SettingValues } from '../../features/settings/settingsSave';

export function SettingsPage() {

  const { theme, setTheme } = useTheme();
  const { logout } = useAuth();
  const navigate = useNavigate();

  // null = 서버 값을 아직 받지 못했다. 기본값을 두지 않는다: 조회가 실패한 채 기본값을 그리면 그 값이 저장돼 실제 설정을 덮어썼다.
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [backendLoading, setBackendLoading] = useState(true);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);

  // 첫 조회와 `다시 시도`가 같은 함수다(예전에는 두 벌이라 한쪽에 같은 줄이 두 번 들어가 있었다).
  const load = useCallback(async () => {
    setBackendLoading(true);
    try {
      const s = await api.getSettings();
      setSettings({
        ...s,
        alerts: { ...s.alerts, ackNotify: s.alerts.ackNotify ?? true },
        retention: { ...s.retention, auditDays: s.retention.auditDays ?? 90 },
      });
      setSettingsError(null);
    } catch (error) {
      setSettingsError(getErrorMessage(error));
    } finally {
      setBackendLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // 모든 설정은 선택 즉시 저장한다. 바꾼 필드만 보내고(서버가 나머지를 그대로 둔다), 실패하면 그 필드만 되돌린다.
  const save = <K extends SettingKey>(key: K) => (value: SettingValues[K]) => {
    const plan = planSettingSave(settings, key, value);
    if (!settings || !plan) return;
    const prev = readSetting(settings, key);
    setSettings(plan.next);
    api.updateSettings(plan.patch).then(
      () => { toast.success('저장되었습니다'); },
      (error: unknown) => {
        setSettings((s) => planSettingSave(s, key, prev)?.next ?? s);
        toast.error(getErrorMessage(error));
      },
    );
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      await api.resetAccount();
      toast.success('계정이 초기화되었습니다. 다시 로그인해 주세요.');
      logout();
      navigate('/login');
    } catch (error) {
      toast.error(getErrorMessage(error));
      setResetting(false);
    }
  };

  const sharedProps = {
    theme,
    settings,
    backendLoading,
    settingsError,
    showResetConfirm,
    resetting,
    onThemeChange: setTheme,
    onMetricsRetentionChange: save('metrics'),
    onLogsRetentionChange: save('logs'),
    onAuditDaysChange: save('auditDays'),
    onCollectIntervalChange: save('collectInterval'),
    onConsecutiveFailuresChange: save('consecutiveFailures'),
    onAckNotifyChange: save('ackNotify'),
    onResetClick: () => !env.useMock && setShowResetConfirm(true),
    onResetConfirm: handleReset,
    onResetCancel: () => setShowResetConfirm(false),
    onRetryLoad: () => void load(),
  } as const;

  return <SettingsView {...sharedProps} />;
}
