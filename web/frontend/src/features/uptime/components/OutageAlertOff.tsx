import { useRef, useState } from 'react';
import { BellOff } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Button } from '../../../components/common';
import { ViewerLock } from '../../../components/common/ViewerLock';
import { api, type AlertRule, type UptimeMonitor } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { coversOutage } from '../../alerts/alertTarget';

/**
 * 장애가 나도 알리는 켜진 규칙이 없는 모니터의 상태 줄 한 마디와 켜기 버튼. 규칙이 있거나 아직 모르면 아무것도 그리지 않는다.
 * 규칙은 화면이 처음 불러온 것을 받는다: 여기서 따로 부르면 상태 줄이 늦게 한 줄 늘어 본문이 밀렸다.
 * 켜면 이 모니터의 꺼 둔 규칙을 다시 켜고, 없으면 추가 대화 상자의 `장애가 생기면 알림`과 같은 규칙을 만든다(createMonitorDownRule).
 */
export function OutageAlertOff({ monitor, initialRules }: { monitor: UptimeMonitor; initialRules: AlertRule[] | null }) {
  const [rules, setRules] = useState(initialRules);
  const [saving, setSaving] = useState(false);
  const line = useRef<HTMLSpanElement>(null);
  const covered = (rows: AlertRule[]) => rows.some((rule) => rule.isEnabled && coversOutage(rule, monitor.id));
  if (!rules || covered(rules)) return null;

  const enable = async () => {
    setSaving(true);
    try {
      const latest = await api.getAlertRules();
      if (!covered(latest)) {
        const off = latest.find((rule) => rule.serviceId === monitor.id && coversOutage(rule, monitor.id));
        if (off) await api.toggleAlertRule(off.id);
        else await api.createAlertRule({
          name: `${monitor.name} 장애`, type: 'service', serviceId: monitor.id, metric: 'http_status', operator: 'gte', threshold: 400,
          // 규칙과 장애 기록이 같은 횟수에서 장애로 본다(checker.FailureThreshold).
          duration: monitor.type === 'push' ? 1 : (await api.getSettings()).alerts.consecutiveFailures,
          severity: 'critical', cooldown: 0, channelIds: [],
        });
      }
      const rows = await api.getAlertRules();
      // 켜면 이 줄이 사라진다. 포커스는 머리말의 `일시정지`로 옮긴다.
      if (line.current?.contains(document.activeElement)) line.current.closest('header')?.querySelector<HTMLElement>('[data-active-toggle]')?.focus();
      setRules(rows);
      toast.success('장애 알림을 켰습니다');
    } catch (error) {
      toast.error(`장애 알림을 켜지 못했습니다. ${getErrorMessage(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    // 버튼(32px)이 20px 상태 줄을 늘리지 않게 위아래 6px을 거둔다. 일시정지하면 이 묶음이 사라져 본문이 12px 올라갔다.
    <span ref={line} className="inline-flex items-center gap-x-1 sm:-my-1.5">
      <span className="inline-flex items-center gap-1.5 text-text-muted"><BellOff />장애 알림 꺼짐</span>
      <ViewerLock><Button size="sm" variant="ghost" loading={saving} onClick={() => void enable()}>알림 켜기</Button></ViewerLock>
    </span>
  );
}
