
const GitHubIcon = () => (
  <svg viewBox="0 0 24 24" className="size-4 fill-current" aria-hidden="true">
    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844a9.59 9.59 0 012.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
  </svg>
);

export function Footer() {


  const currentYear = new Date().getFullYear();

  return (
    // 뼈대가 있는 동안은 자리만 둔다. 뼈대가 본문보다 짧아 화면 가운데에 보이던 바닥글이 다 불러온 뒤 아래로 밀려났다.
    <footer className="group-has-[[data-skeleton]]/page:invisible">
      {/* 본문 컨테이너(p-4 sm:px-6)와 동일 패딩. 위 선은 본문 정렬선 안에만 긋는다(2026-12-19): 화면 끝까지 그으면 본문 스크롤 막대 자리에서 끊겨
          상단 줄 선(화면 끝까지)과 오른쪽 끝이 달랐다. 바닥글은 스크롤 영역 안이라 막대 자리 너머로 그을 수 없다. */}
      <div data-page-frame className="mx-auto page-frame px-4 sm:px-6 lg:px-8 pb-3">
        <div className="flex flex-col md:flex-row items-center justify-between gap-label border-t border-border pt-3 type-caption text-text-faint">
          <span>© {currentYear} EveryUp</span>

          <div className="flex items-center gap-4">
            <a
              href="https://github.com/ai-turn/everyup"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-text-muted link-underline"
            >
              <GitHubIcon />
              <span>GitHub</span>
            </a>
            <a
              href="https://github.com/ai-turn/everyup/issues"
              target="_blank"
              rel="noopener noreferrer"
              className="text-text-muted link-underline"
            >
              피드백 보내기
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
