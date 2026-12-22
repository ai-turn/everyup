import type { ResourceColumn } from '../../components/common/ResourceTable';
import type { AgentServiceFlat } from '../../services/api';

import { ContainerRestarts, RESTART_LABEL } from './ContainerRestarts';

export function containerStatusColumns<Row>(container: (row: Row) => AgentServiceFlat | undefined, state: ResourceColumn<Row>['render']): ResourceColumn<Row>[] {
  return [
    { key: 'state', label: '상태', className: 'w-28', render: state },
    { key: 'restarts', label: RESTART_LABEL, className: 'w-20', align: 'right', render: row => {
      const service = container(row);
      return service && <ContainerRestarts service={service} />;
    } },
  ];
}
