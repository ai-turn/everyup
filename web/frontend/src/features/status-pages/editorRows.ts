import type { StatusPageEntry } from '../../services/api/statusPages';

/** 서버와 같은 규칙(handlers/status_pages.go statusPageSlugPattern). */
export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** 편집기의 한 줄. 체크하지 않은 모니터도 목록에 있어야 고를 수 있으므로 저장된 줄(entries)과 따로 둔다. */
export type EditorRow =
  | { key: string; kind: 'section'; name: string }
  | { key: string; kind: 'monitor'; serviceId: string; name: string; checked: boolean };

/** 저장된 순서대로 공개한 줄을 놓고, 아직 고르지 않은 모니터를 그 뒤에 붙인다. */
export function rowsFrom(entries: StatusPageEntry[], monitors: { id: string }[]): EditorRow[] {
  const known = new Set(monitors.map((m) => m.id));
  const rows: EditorRow[] = entries.flatMap((entry, index): EditorRow[] => {
    if (!entry.serviceId) return [{ key: `s${index}`, kind: 'section', name: entry.name }];
    return known.has(entry.serviceId) ? [{ key: entry.serviceId, kind: 'monitor', serviceId: entry.serviceId, name: entry.name, checked: true }] : [];
  });
  const published = new Set(entries.map((e) => e.serviceId));
  for (const m of monitors) {
    if (!published.has(m.id)) rows.push({ key: m.id, kind: 'monitor', serviceId: m.id, name: '', checked: false });
  }
  return rows;
}

/** 저장할 줄: 이름이 있는 구역 제목과 체크한 모니터. */
export function entriesFrom(rows: EditorRow[]): StatusPageEntry[] {
  return rows.flatMap((row): StatusPageEntry[] => {
    if (row.kind === 'section') return row.name.trim() ? [{ name: row.name.trim() }] : [];
    return row.checked ? [{ serviceId: row.serviceId, name: row.name.trim() }] : [];
  });
}

/** 체크했는데 표시 이름이 빈 모니터가 있으면 저장하지 않는다(서버도 거절한다). */
export const missingDisplayName = (rows: EditorRow[]) => rows.some((row) => row.kind === 'monitor' && row.checked && !row.name.trim());

export function moveRow<T>(rows: T[], from: number, to: number): T[] {
  if (from === to || to < 0 || to >= rows.length) return rows;
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** 배지 두 개를 한 줄로 붙인 조각. 링크는 공개 페이지다(목업 §4). */
export function badgeSnippets(origin: string, slug: string, badgeSlug: string, name: string) {
  const page = `${origin}/status/${slug}`;
  const base = `${page}/badge/${encodeURIComponent(badgeSlug)}`;
  const status = `${base}/status.svg`;
  const uptime = `${base}/uptime.svg`;
  return {
    markdown: `[![${name} 상태](${status})](${page}) [![${name} 업타임](${uptime})](${page})`,
    html: `<a href="${page}"><img src="${status}" alt="${name} 상태"></a> <a href="${page}"><img src="${uptime}" alt="${name} 업타임"></a>`,
    url: status,
  };
}
