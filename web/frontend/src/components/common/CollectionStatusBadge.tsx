import { StatusLight } from './StatusLight';
import { COLLECTION_STATUS_LABEL, COLLECTION_STATUS_TONE, type CollectionStatus } from './collectionStatus';

export type { CollectionStatus };

/** Collection state is deliberately independent from the service health badge. */
export function CollectionStatusBadge({ status }: { status: CollectionStatus }) {
  return <StatusLight tone={COLLECTION_STATUS_TONE[status]} label={COLLECTION_STATUS_LABEL[status]} />;
}
