import { env } from '../../config/env';
import { DemoScenarioSwitcher } from './DemoScenarioSwitcher';
import { DemoHelpLinks } from './DemoHelpLinks';

export function DemoBanner() {
  if (!env.isDemoMode) return null;

  return (
    <div data-demo-chrome className="lg:hidden w-full shrink-0 border-b border-border bg-surface">
      {/* 한 줄: 설명 두 줄 + 라벨 붙은 선택 상자 + 링크 줄이 첫 화면을 약 96px 밀어냈다. 사이드바 카드와 같은 구성이다.
          줄을 바꾸지 않는다(320px에서 세 줄 105px이 되었다). 선택 상자가 남는 폭을 쓰고, 링크는 오른쪽 끝에 붙는다.
          좌우 여백은 아래 모바일 상단 줄(Header)과 같아 로고와 같은 세로선에서 시작한다. */}
      <div className="flex items-center gap-x-3 px-4 py-1.5 sm:px-6">
        {/* 360px 아래에서는 라벨을 낭독기에만 남긴다. 그대로 두면 선택 상자가 두 글자 폭으로 줄었다. */}
        <span className="shrink-0 type-label text-text max-[22.5rem]:sr-only">Live Demo</span>
        <div className="min-w-0 max-w-36 flex-1"><DemoScenarioSwitcher bare /></div>
        <div className="ml-auto shrink-0"><DemoHelpLinks /></div>
      </div>
    </div>
  );
}
