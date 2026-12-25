import { useEffect, useRef, useState } from 'react';
import { BellOff } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Button } from '../../../components/common';
import { ViewerLock } from '../../../components/common/ViewerLock';
import { api, type AlertRule, type UptimeMonitor } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { coversOutage } from '../../alerts/alertTarget';

/**
 * 장애가 나도 알리는 켜진 규칙이 없는 모니터의 상태 줄 한 마디와 켜기 버튼. 규칙이 있거나 아직 모르면 아무것도 그리지 않는다.
 * 켜면 이 모니터의 꺼 둔 규칙을 다시 켜고, 없으면 추가 대화 상자의 `장애가 생기면 알림`과 같은 규칙을 만든다(createMonitorDownRule).
 */
export function OutageAlertOff({ monitor }: { monitor: UptimeMonitor }) {
  const [rules, setRules] = useState<AlertRule[] | null>(null);
  const [saving, setSaving] = useState(false);
  const line = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let active = true;
    api.getAlertRules().then((rows) => { if (active) setRules(rows); }, () => { /* 규칙을 모르면 없다고 하지 않는다. */ });
    return () => { active = false; };
  }, []);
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
          name: `${monitor.name} 다운`, type: 'service', serviceId: monitor.id, metric: 'http_status', operator: 'gte', threshold: 400,
          // 규칙과 장애 기록이 같은 횟수에서 장애로 본다(checker.FailureThreshold).
          duration: monitor.type === 'push' ? 1 : (await api.getSettings()).alerts.consecutiveFailures,
          severity: 'critical', cooldown: 0, channelIds: [],
        });
      }
      const rows = await api.getAlertRules();
      // 켜면 이 줄이 사라진다. 포커스는 바로 앞의 조작(일시정지)으로 옮긴다.
      if (line.current?.contains(document.activeElement)) line.current.parentElement?.previousElementSibling?.querySelector('button')?.focus();
      setRules(rows);
      toast.success('장애 알림을 켰습니다');
    } catch (error) {
      toast.error(`장애 알림을 켜지 못했습니다. ${getErrorMessage(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <span ref={line} className="inline-flex items-center gap-x-1">
      <span className="inline-flex items-center gap-1.5 text-text-muted"><BellOff />장애 알림 없음</span>
      <ViewerLock><Button size="sm" variant="ghost" loading={saving} onClick={() => void enable()}>알림 켜기</Button></ViewerLock>
    </span>
  );
}
