export function connectionBaseUrl(publicUrl: string, apiBaseUrl: string, origin: string): string {
  try {
    const base = publicUrl.trim() || new URL(apiBaseUrl, origin).href.replace(/\/api\/v1\/?$/, '');
    return validConnectionUrl(base) ? base.replace(/\/+$/, '') : '';
  } catch { return ''; }
}

/** 이 컴퓨터에서만 열리는 주소. */
export const isLoopbackHost = (hostname: string) => /^(localhost|.+\.localhost|127(\.\d+){3}|\[?::1\]?|0\.0\.0\.0)$/i.test(hostname);

export function validConnectionUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname)
      && !url.username && !url.password && !url.search && !url.hash
      && !isLoopbackHost(url.hostname);
  } catch { return false; }
}
