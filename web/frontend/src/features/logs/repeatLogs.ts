import type { LogEntry } from '../../services/api';

/** 조회 순서에서 연달아 오는 동일 로그만 접고, 원본 건수와 페이지 범위는 보존한다. */
export function repeatLogs(logs: LogEntry[]) {
  const rows: [LogEntry, ...LogEntry[]][] = [];
  let previousKey: string | undefined;
  for (const log of logs) {
    const key = JSON.stringify([
      Math.floor(Date.parse(log.createdAt) / 1000), log.level, log.message, log.serviceId, log.agentId, log.serviceName,
    ]);
    const previous = rows[rows.length - 1];
    if (previous && previousKey === key) previous.push(log);
    else rows.push([log]);
    previousKey = key;
  }
  return rows;
}
