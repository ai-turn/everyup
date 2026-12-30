import { Link } from 'react-router-dom';
import { useKeptState } from '../../hooks/useKeptState';
import { ContainerName } from '../../components/common';
import type { VersionPlace } from '../../services/api';
import { formatDateTime } from '../../utils/incidentFormat';
import { containerPath } from '../docker/dockerPaths';
import { appPath, serverPath } from '../servers/serverPaths';

const SHOWN = 3;

function PlaceName({ place }: { place: VersionPlace }) {
  const { kind, id = '', name, serverId = '', serverName } = place;
  const link = 'link-underline';
  if (kind === 'container') return <Link to={containerPath(serverId, id)} className={link}>{serverName}의 <ContainerName name={name} wrap /> 컨테이너</Link>;
  if (kind === 'app') return <Link to={appPath(serverId, id)} className={link}>{serverName}의 {name} 앱</Link>;
  return kind === 'server' ? <Link to={serverPath(serverId)} className={link}>{name}</Link> : <>{name}</>;
}

/** 프로그램을 쓰는 곳. 셋까지 보이고 나머지는 펼친다. 하루 넘게 새 목록이 오지 않은 곳은 마지막 수집 시각을 붙인다. */
export function VersionPlaces({ places, label }: { places: VersionPlace[]; label: string }) {
  const [expanded, setExpanded] = useKeptState(label, false);
  // 하나를 접으려고 단추를 두면 그 단추가 이름만큼 자리를 차지한다.
  const folds = places.length > SHOWN + 1;
  const shown = folds && !expanded ? places.slice(0, SHOWN) : places;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      <ul aria-label={label} className="contents">
        {shown.map((place) => (
          <li key={`${place.kind}:${place.serverId}:${place.id}:${place.name}`} className="min-w-0 wrap-anywhere text-text">
            <PlaceName place={place} />
            {place.collectedAt && <span className="text-text-muted"> (마지막 수집 {formatDateTime(place.collectedAt)})</span>}
          </li>
        ))}
      </ul>
      {folds && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)} className="cursor-pointer text-text-muted link-underline">
          {expanded ? '접기' : `${places.length - SHOWN}곳 더 보기`}
        </button>
      )}
    </div>
  );
}
