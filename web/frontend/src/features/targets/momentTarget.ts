import { useCallback, useMemo, useState } from 'react';
import type { MomentPaths, MomentTarget } from '../../components/charts';
import { api, type AgentServiceFlat, type DatabaseStatus, type ObservedService } from '../../services/api';
import { containerPath } from '../docker/dockerPaths';
import { appPath, serverPath } from '../servers/serverPaths';
import type { ServerRow } from '../servers/serverStatus';

// 그래프에서 고정한 시각이 갈 곳(MomentPlot의 `target`). 대상이 보내지 않는 데이터의 주소는 넣지 않는다.

export const appMoment = (serverId: string, { id, signals }: Pick<ObservedService, 'id' | 'signals'>): MomentPaths => ({
  ...(signals.includes('logs') && { logs: appPath(serverId, id, 'logs') }),
  ...(signals.includes('traces') && { requests: appPath(serverId, id, 'requests') }),
});

/** `signals`를 모르면(아직 읽는 중이거나 실패) 둘 다 둔다. */
export const containerMoment = (serverId: string, key: string, signals?: readonly string[]): MomentPaths => ({
  ...((signals?.includes('logs') ?? true) && { logs: `${containerPath(serverId, key)}?tab=logs` }),
  ...((signals?.includes('traces') ?? true) && { requests: `${containerPath(serverId, key)}?tab=requests` }),
});

export const serverMoment = ({ server, capabilities }: Pick<ServerRow, 'server' | 'capabilities'>): MomentPaths => ({
  ...(capabilities.logs !== null && { logs: serverPath(server.id, 'logs') }),
  ...(capabilities.api !== null && { requests: serverPath(server.id, 'api') }),
});

/** 서버의 자원 그래프. Docker 서버는 그때의 컨테이너도 볼 수 있다. */
export const hostMoment = (row: ServerRow): MomentPaths => ({ ...(row.targets.docker && { containers: serverPath(row.server.id, 'containers') }), ...serverMoment(row) });

type Container = Pick<AgentServiceFlat, 'agentId' | 'key' | 'name'>;

/**
 * 컨테이너가 보내는 데이터는 Docker Collector가 받은 기록으로 안다. 그래프에 마우스나 포커스가 들어올 때 한 번만 읽어,
 * 보기만 할 때는 요청이 늘지 않는다.
 */
export function useContainerMoment(serverId: string, container?: Container): MomentTarget {
  const [signals, setSignals] = useState<string[]>();
  const [asked, setAsked] = useState(false);
  const { agentId, key, name } = container ?? {};
  const reach = useCallback(() => {
    if (!agentId || asked) return;
    setAsked(true);
    api.getCollectorSetupStatus(agentId).then((status) => setSignals(status.signals.filter((item) => item.serviceName === name).map((item) => item.signal)), () => {});
  }, [agentId, asked, name]);
  return useMemo(() => ({ paths: key === undefined ? {} : containerMoment(serverId, key, signals), reach }), [serverId, key, signals, reach]);
}

/** DB는 그 서버의 로그와 API 요청이다. 컨테이너로 실행하는 DB의 로그는 그 컨테이너의 것이다. */
export function useDatabaseMoment(row: ServerRow | undefined, db: Pick<DatabaseStatus, 'container'>): MomentTarget {
  const container = db.container ? row?.knownContainers.find(({ key }) => key === db.container) : undefined;
  const own = useContainerMoment(row?.server.id ?? '', container);
  const server = row ? serverMoment(row) : {};
  const logs = container ? own.paths.logs : server.logs;
  const { requests } = server;
  return useMemo(() => ({ paths: { logs, requests }, reach: own.reach }), [logs, requests, own.reach]);
}
