/**
 * 컨테이너 이름 `프로젝트/서비스`(Docker Collector가 짓는다). 프로젝트와 `/`는 흐리게, 서비스는 놓인 자리의 글자 그대로 그린다.
 * Compose로 띄우지 않은 컨테이너는 이름에 `/`가 없어 그대로다. 앱 이름은 사용자가 지은 것이라 여기로 그리지 않는다.
 * 알림, 토스트, 문서 제목처럼 글로만 쓰는 곳은 이름 문자열을 그대로 쓴다.
 *
 * 자리가 좁으면 프로젝트부터 줄고 서비스는 남는다: 끝에서 자르면 `web`과 `worker`를 구분할 수 없다. 잘린 이름은 감싼 링크의
 * `<Tooltip content={name} overflow>`가 연다(`data-overflow`). `wrap`은 줄을 바꾸는 자리(화면 제목, 원인 문장)다. 거기서는 자르지 않는다.
 * `text`는 이름이 든 문장이나 선택지다(`shop/api 응답 없음`). 문장에 이름이 없으면 문장만 그린다.
 */
export function ContainerName({ name, text = name ?? '', wrap = false }: { name: string | undefined; text?: string; wrap?: boolean }) {
  const at = name ? text.indexOf(name) : -1;
  const slash = name ? name.indexOf('/') : -1;
  if (at < 0 || slash < 0) return <>{text}</>;
  const before = text.slice(0, at);
  const project = text.slice(at, at + slash);
  const rest = text.slice(at + slash + 1);
  if (wrap) return <>{before}<span className="text-text-faint">{project}/</span>{rest}</>;
  return (
    <>
      {/* flex의 칸은 접근성 이름에서 띄어 읽힌다(`shop/ api`). 낭독과 복사는 이 글자가 맡고 보이는 글자는 숨긴다. */}
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="inline-flex max-w-full min-w-0 select-none">
        {before && <span className="shrink-0 whitespace-pre">{before}</span>}
        {/* 세 글자까지는 `…`보다 짧아 줄이지 않는다. */}
        <span data-overflow className={`${project.length > 3 ? 'min-w-[2.5ch] shrink-[9999]' : 'shrink-0'} truncate text-text-faint`}>{project}</span>
        <span className="shrink-0 text-text-faint">/</span>
        {/* 프로젝트가 다 줄어든 뒤에도 자리가 모자라면 줄을 바꾼다. */}
        <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">{rest}</span>
      </span>
    </>
  );
}
