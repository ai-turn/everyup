import { useCallback, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../utils/errors';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { api, type AppSettings } from '../../services/api';
import { env } from '../../config/env';
import { ConfirmDialog } from '../../components/common';
import { SettingsView } from '../../features/settings/components/SettingsView';
import {
  planSettingSave, readSetting, SETTING_LABEL, settingValueLabel, shortensRetention, type SettingKey, type SettingValues,
} from '../../features/settings/settingsSave';

type PendingShorten = { [K in SettingKey]: { key: K; value: SettingValues[K] } }[SettingKey];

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
  const [shortening, setShortening] = useState<PendingShorten | null>(null);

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

  // 바꾼 필드만 보내고(서버가 나머지를 그대로 둔다), 실패하면 그 필드만 되돌린다.
  const commit = <K extends SettingKey>(key: K, value: SettingValues[K]) => {
    const plan = planSettingSave(settings, key, value);
    if (!settings || !plan) return;
    const prev = readSetting(settings, key);
    const [label, object] = SETTING_LABEL[key];
    setSettings(plan.next);
    api.updateSettings(plan.patch).then(
      () => { toast.success(`저장했습니다: ${label} ${settingValueLabel(key, value)}`); },
      (error: unknown) => {
        setSettings((s) => planSettingSave(s, key, prev)?.next ?? s);
        toast.error(`${label}${object} 저장하지 못해 이전 값으로 되돌렸습니다. ${getErrorMessage(error)}`);
      },
    );
  };

  // 모든 설정은 선택 즉시 저장한다. 보존 기간을 줄일 때만 먼저 묻는다: 그보다 오래된 데이터가 자정에 지워지고 되돌릴 수 없다(DESIGN.md §6).
  const save = <K extends SettingKey>(key: K) => (value: SettingValues[K]) => {
    if (settings && shortensRetention(key, readSetting(settings, key), value)) {
      setShortening({ key, value } as PendingShorten);
      return;
    }
    commit(key, value);
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      await api.resetAccount();
      // 초기화 뒤에는 로그인할 계정이 없다. 다음 화면은 관리자 계정을 만드는 초기 설정이다.
      toast.success('모든 계정을 삭제했습니다. 관리자 계정을 새로 만드세요.');
      logout();
      navigate('/login');
    } catch (error) {
      // 창이 열린 채의 실패는 ToastLayer가 창 안 role=alert 문단으로 그린다(DESIGN.md §7 토스트).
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

  const [shortenLabel, shortenObject] = shortening ? SETTING_LABEL[shortening.key] : ['', ''];
  // ponytail: `로`는 줄인 값이 늘 `N일`이라서 맞다(가장 긴 `1년`으로는 줄일 수 없다). 다른 단위가 생기면 조사를 고른다.
  const shortenTo = shortening ? settingValueLabel(shortening.key, shortening.value) : '';
  return (
    <>
      <SettingsView {...sharedProps} />
      <ConfirmDialog
        isOpen={shortening !== null}
        onClose={() => setShortening(null)}
        onConfirm={() => { if (shortening) commit(shortening.key, shortening.value); setShortening(null); }}
        title={`${shortenLabel}${shortenObject} ${shortenTo}로 줄일까요?`}
        message={`${shortenTo}보다 오래된 데이터는 오늘 자정에 삭제되고 되돌릴 수 없습니다.`}
        confirmLabel={`${shortenTo}로 줄이기`}
      />
    </>
  );
}
