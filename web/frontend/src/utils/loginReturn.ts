// 로그인 뒤 돌아올 주소. 알림의 확인 처리 링크(`/incidents/12?ack=1`)를 로그인 전이나 세션이 끝난 채 열어도 로그인 뒤 그 링크로 돌아온다.

/** 세션이 끝나 로그인 화면으로 보낼 주소. 지금 주소(basename을 뺀 경로 + 쿼리)를 `from`에 담는다. */
export function loginRedirect(pathname: string, search: string, basename: string): string {
  const path = pathname.startsWith(basename) ? `/${pathname.slice(basename.length)}`.replace(/^\/+/, '/') : pathname;
  const here = path + search;
  return here === '/' || here.startsWith('/login') ? '/login' : `/login?from=${encodeURIComponent(here)}`;
}

/** 로그인 화면이 받은 `from`. 앱 안의 경로만 받는다(`//host`, `/\host`는 다른 사이트로 읽힐 수 있다). */
export function safeReturnPath(raw: string | null | undefined): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/\\') ? raw : '/';
}
