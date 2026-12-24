import { useEffect, useState } from 'react';
import { api, type AlertRule } from '../../services/api';
import type { AuditNames } from './auditDisplay';

/** 감사 기록이 ID로만 가리키는 것들: 대상의 이름과, 임계값의 단위를 아는 알림 규칙. */
export interface AuditRefs { names: AuditNames; rules: ReadonlyMap<string, AlertRule> }

const rows = <T,>(result: PromiseSettledResult<T[] | null | undefined>): T[] => result.status === 'fulfilled' ? result.value ?? [] : [];

/** 처음 필요할 때(상세를 펼치거나 검색할 때) 한 번 받는다. 목록 하나가 실패하면 그 이름만 ID로 남는다. */
export function useAuditRefs(wanted: boolean): AuditRefs | null {
  const [refs, setRefs] = useState<AuditRefs | null>(null);
  const load = wanted && refs === null;
  useEffect(() => {
    if (!load) return;
    let live = true;
    void Promise.allSettled([
      api.getAlertRules(), api.getServers({ includeDocker: true }), api.getUptimeMonitors(), api.getObservedServices(),
      api.getNotificationChannels(), api.getAgents(), api.getInfrastructureResources(), api.getAllAgentServicesFlat(),
    ]).then(([rules, servers, monitors, apps, channels, agents, infrastructure, containers]) => {
      if (!live) return;
      // Docker 서버와 그 Collector는 ID가 같을 수 있다. 화면의 이름은 서버 이름이라 서버를 뒤에 넣는다.
      const named = [...rows(infrastructure), ...rows(agents), ...rows(channels), ...rows(apps), ...rows(monitors), ...rows(servers)];
      setRefs({
        names: new Map([...rows(containers).map((c): [string, string] => [c.key, c.name]), ...named.map((row): [string, string] => [row.id, row.name])]),
        rules: new Map(rows(rules).map((rule) => [rule.id, rule])),
      });
    });
    return () => { live = false; };
  }, [load]);
  return refs;
}
