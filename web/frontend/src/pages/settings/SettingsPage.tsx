import { useCallback, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../utils/errors';
import { useAuth } from '../../contexts/AuthContext';
import { api, type AppSettings } from '../../services/api';
import { SettingsView, type SaveSetting } from '../../features/settings/components/SettingsView';
import { planSettingSave } from '../../features/settings/settingsSave';

export function SettingsPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();

  // null = 서버 값을 아직 받지 못했다. 기본값을 두지 않는다: 조회가 실패한 채 기본값을 그리면 그 값이 저장돼 실제 설정을 덮어썼다.
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // 첫 조회와 `다시 시도`가 같은 함수다(예전에는 두 벌이라 한쪽에 같은 줄이 두 번 들어가 있었다).
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const s = await api.getSettings();
      setSettings({
        ...s,
        alerts: { ...s.alerts, ackNotify: s.alerts.ackNotify ?? true },
        retention: { ...s.retention, auditDays: s.retention.auditDays ?? 90 },
      });
      setLoadError(null);
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // 바꾼 필드만 보내고(서버가 나머지를 그대로 둔다), 저장된 뒤에만 화면 값을 바꾼다. 실패는 그 줄이 보인다.
  const save: SaveSetting = async (key, value) => {
    const plan = planSettingSave(settings, key, value);
    if (!plan) return;
    await api.updateSettings(plan.patch);
    setSettings((s) => planSettingSave(s, key, value)?.next ?? s);
  };

  const reset = async () => {
    try {
      await api.resetAccount();
      // 초기화 뒤에는 로그인할 계정이 없다. 다음 화면은 관리자 계정을 만드는 초기 설정이다.
      toast.success('모든 계정을 삭제했습니다. 관리자 계정을 새로 만드세요.');
      logout();
      navigate('/login');
      return true;
    } catch (error) {
      // 창이 열린 채의 실패는 ToastLayer가 창 안 role=alert 문단으로 그린다(DESIGN.md §7 토스트).
      toast.error(getErrorMessage(error));
      return false;
    }
  };

  return <SettingsView settings={settings} loading={loading} loadError={loadError} onRetryLoad={() => void load()} onSave={save} onReset={reset} />;
}
