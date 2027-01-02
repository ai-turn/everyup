import { ContainerName, Tooltip } from '../../../components/common';
import type { TrafficOwner } from '../../../services/api';
import { ownerName, type ServerTarget } from '../serverTargets';

/** 서버 전체의 표와 목록에서 그 줄이 누구의 것인지. 좁으면 잘리고, 잘린 이름은 올리면 모두 보인다. */
export function OwnerName({ targets, row }: { targets: ServerTarget[]; row: TrafficOwner }) {
  const { name, container } = ownerName(targets, row);
  return <Tooltip content={name} overflow><span data-overflow className="block min-w-0 truncate">{container ? <ContainerName name={name} /> : name}</span></Tooltip>;
}
