import { api, type ObservedService, type TelemetrySignal } from '../../services/api';
import { readLatest } from '../../utils/readLatest';

/** 앱에 데이터 유형을 더한다. 화면의 앱이 아니라 지금의 앱에 더한다(그 사이의 연결 해제를 되돌리지 않게). */
export async function addSignals(app: { id: string }, signals: readonly TelemetrySignal[]): Promise<ObservedService> {
  const latest = await readLatest(() => api.getObservedService(app.id), '연결');
  return api.updateObservedService(latest.id, { name: latest.name, serverId: latest.serverId, signals: [...new Set([...latest.signals, ...signals])] });
}
