import { ApiError } from '../../utils/errors';
import { legacyTargetPath, serverPath, type ServerCapability } from './serverPaths';

/** 옛 대상 주소를 옮길 때 쓰는 조회. 화면은 `api`를 넘기고, 단위 테스트는 가짜를 넘긴다. */
export interface LegacyLookups {
  /** 대상 하나(모니터, 인프라 리소스, 앱). 없으면 null이거나 404를 던진다. */
  target: (kind: ServerCapability, id: string) => Promise<{ serverId?: string } | null>;
  /** Docker 환경(= 같은 ID의 서버, ADR 0012)의 ID 목록. */
  dockerEnvironmentIds: () => Promise<string[]>;
}

/**
 * 옛 기능별 메뉴의 대상 주소(`/uptime/:id`, `/logs/:id` 등)가 옮겨 갈 주소. 대상이 없으면 null, 조회가 실패하면 던진다.
 * Docker 환경의 인프라 리소스는 그 환경과 ID가 같다. 단건 조회는 직접 연결 리소스만 찾으므로(404) 환경 목록에서 찾는다.
 */
export async function legacyDestination(kind: ServerCapability, id: string, search: string, lookups: LegacyLookups): Promise<string | null> {
  const target = await lookups.target(kind, id).catch((cause: unknown) => {
    if (kind === 'infrastructure' && cause instanceof ApiError && cause.status === 404) return null;
    throw cause;
  });
  if (target?.serverId) return legacyTargetPath(kind, id, target.serverId, search);
  // 서버가 없는 모니터나 앱은 있을 수 없는 데이터라 찾지 못한 것으로 본다.
  if (kind !== 'infrastructure') return null;
  return (await lookups.dockerEnvironmentIds()).includes(id) ? serverPath(id, 'infrastructure') : null;
}
