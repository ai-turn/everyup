import { useCallback, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../utils/errors';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';
import { env } from '../../config/env';
import { SettingsView } from '../../features/settings/components/SettingsView';

export function SettingsPage() {

  const { theme, setTheme } = useTheme();
  const { logout } = useAuth();
  const navigate = useNavigate();

  const [metricsRetention, setMetricsRetention] = useState('7d');
  const [logsRetention, setLogsRetention] = useState('3d');
  const [auditDays, setAuditDays] = useState(90);
  const [collectInterval, setCollectInterval] = useState(30);
  const [consecutiveFailures, setConsecutiveFailures] = useState(3);
  const [ackNotify, setAckNotify] = useState(true);
  const [backendLoading, setBackendLoading] = useState(true);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);

  // 첫 조회와 `다시 시도`가 같은 함수다(예전에는 두 벌이라 한쪽에 같은 줄이 두 번 들어가 있었다).
  const load = useCallback(async () => {
    setBackendLoading(true);
    try {
      const settings = await api.getSettings();
      setMetricsRetention(settings.retention.metrics);
      setLogsRetention(settings.retention.logs);
      setAuditDays(settings.retention.auditDays ?? 90);
      setCollectInterval(settings.system.collectInterval);
      setConsecutiveFailures(settings.alerts.consecutiveFailures);
      setAckNotify(settings.alerts.ackNotify ?? true);
      setSettingsError(null);
    } catch (error) {
      setSettingsError(getErrorMessage(error));
    } finally {
      setBackendLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // 모든 설정은 선택 즉시 저장 (백엔드 PUT은 부분 업데이트 지원). 실패 시 롤백.
  const saveSetting = async (patch: Parameters<typeof api.updateSettings>[0], rollback: () => void) => {
    try {
      await api.updateSettings(patch);
      toast.success('저장되었습니다');
    } catch (error) {
      rollback();
      toast.error(getErrorMessage(error));
    }
  };

  const handleConsecutiveFailuresChange = (n: number) => {
    const prev = consecutiveFailures;
    setConsecutiveFailures(n);
    saveSetting({ alerts: { consecutiveFailures: n } }, () => setConsecutiveFailures(prev));
  };

  const handleAckNotifyChange = (on: boolean) => {
    setAckNotify(on);
    saveSetting({ alerts: { consecutiveFailures, ackNotify: on } }, () => setAckNotify(!on));
  };

  const handleMetricsRetentionChange = (value: string) => {
    const prev = metricsRetention;
    setMetricsRetention(value);
    saveSetting({ retention: { metrics: value, logs: logsRetention } }, () => setMetricsRetention(prev));
  };

  const handleLogsRetentionChange = (value: string) => {
    const prev = logsRetention;
    setLogsRetention(value);
    saveSetting({ retention: { metrics: metricsRetention, logs: value } }, () => setLogsRetention(prev));
  };

  const handleAuditDaysChange = (days: number) => {
    const prev = auditDays;
    setAuditDays(days);
    saveSetting({ retention: { metrics: metricsRetention, logs: logsRetention, auditDays: days } }, () => setAuditDays(prev));
  };

  const handleCollectIntervalChange = (seconds: number) => {
    const prev = collectInterval;
    setCollectInterval(seconds);
    saveSetting({ system: { collectInterval: seconds } }, () => setCollectInterval(prev));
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
    onThemeChange: setTheme,
    onMetricsRetentionChange: handleMetricsRetentionChange,
    onLogsRetentionChange: handleLogsRetentionChange,
    onAuditDaysChange: handleAuditDaysChange,
    onCollectIntervalChange: handleCollectIntervalChange,
    onConsecutiveFailuresChange: handleConsecutiveFailuresChange,
    onAckNotifyChange: handleAckNotifyChange,
    onResetClick: () => !env.useMock && setShowResetConfirm(true),
    onResetConfirm: handleReset,
    onResetCancel: () => setShowResetConfirm(false),
    onRetryLoad: () => void load(),
  } as const;

  return <SettingsView {...sharedProps} />;
}
