import { useEffect, useState } from 'react';
import { getPublicStatusPage, type PublicStatusPage, type StatusPageTheme } from '../services/api/statusPages';
import { StatusPageView } from '../features/status-pages/StatusPageView';
import { ApiError } from '../utils/errors';

// 공개 상태 페이지의 진입점. 앱(App.tsx)과 따로 빌드되어 방문자는 라우터·인증·차트를 받지 않는다(status.html).
const REFRESH_MS = 60_000;

const slug = decodeURIComponent(/\/status\/([^/]+)\/?$/.exec(location.pathname)?.[1] ?? '');
const prefersDark = matchMedia('(prefers-color-scheme: dark)');

/** 페이지 설정이 정한 테마, 방문자 기기 설정이면 OS의 라이트/다크. */
function applyTheme(theme: StatusPageTheme) {
  document.documentElement.dataset.theme = theme === 'visitor' ? (prefersDark.matches ? 'dark' : 'light') : theme;
}
applyTheme('visitor');

function Message({ title, body }: { title: string; body: string }) {
  return (
    <main id="main-content" className="mx-auto max-w-190 px-6 py-20 text-center type-body">
      <h1 className="type-card-title text-text">{title}</h1>
      <p className="mt-label text-text-muted">{body}</p>
    </main>
  );
}

export function PublicStatusApp() {
  const [page, setPage] = useState<PublicStatusPage | null>(null);
  const [failure, setFailure] = useState<'missing' | 'error' | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let alive = true;
    const load = () => getPublicStatusPage(slug)
      .then((data) => { if (!alive) return; setPage(data); setFailure(null); setNow(new Date()); })
      // A failed refresh keeps the last page on screen; only the first load shows the error.
      .catch((error) => { if (alive) setFailure(error instanceof ApiError && error.status === 404 ? 'missing' : 'error'); });
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!page) return;
    applyTheme(page.theme);
    document.title = `${page.name} 상태`;
    const follow = () => applyTheme(page.theme);
    prefersDark.addEventListener('change', follow);
    return () => prefersDark.removeEventListener('change', follow);
  }, [page]);

  if (failure === 'missing') return <Message title="상태 페이지를 찾을 수 없습니다" body="주소가 바뀌었거나 페이지가 공개되지 않았습니다." />;
  if (!page) return failure ? <Message title="상태를 불러오지 못했습니다" body="1분 뒤에 다시 시도합니다." /> : null;
  return <main id="main-content"><StatusPageView page={page} now={now} /></main>;
}

