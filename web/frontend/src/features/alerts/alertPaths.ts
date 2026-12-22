
export function channelAlertsPath(tab: 'rules' | 'history', channel: string, status?: 'failed'): string {
  const params = new URLSearchParams({ tab, channel });
  if (status) params.set('status', status);
  return `/alerts?${params}`;
}
